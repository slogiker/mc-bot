import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { loaderRelease, type ForgePlatform, type LoaderRelease } from "./loader-catalog";
export type { ForgePlatform } from "./loader-catalog";
const receipt = ".mc-bot-loader.json";

// Deliberately allow only these modern, independently pinned installer artifacts.
const pins = {
  forge: {
    minecraftVersion: "1.21.1", loaderVersion: "1.21.1-52.1.0",
    url: "https://maven.minecraftforge.net/net/minecraftforge/forge/1.21.1-52.1.0/forge-1.21.1-52.1.0-installer.jar",
    sha256: "f1b620f2879ad6a5bbe15daba4d8f81eab9f5e08004967604960b98996bdebc4",
    argfile: "libraries/net/minecraftforge/forge/1.21.1-52.1.0/unix_args.txt"
  },
  neoforge: {
    minecraftVersion: "1.21.1", loaderVersion: "21.1.172",
    url: "https://maven.neoforged.net/releases/net/neoforged/neoforge/21.1.172/neoforge-21.1.172-installer.jar",
    sha256: "3fd19389ffc21d528ce5411a7e650d09201c9d7c911578362a17fa94559eb894",
    argfile: "libraries/net/neoforged/neoforge/21.1.172/unix_args.txt"
  }
} as const;

export function getPinnedLoader(platform: string, version: string) {
  if (platform !== "forge" && platform !== "neoforge") return null;
  const pin = pins[platform];
  return version === pin.minecraftVersion ? pin : null;
}

export function loaderLaunchArgs(platform: string, version: string): string[] {
  const pin = getPinnedLoader(platform, version);
  if (!pin) throw new Error(`Unsupported ${platform} Minecraft version ${version}`);
  return [`@${pin.argfile}`, "nogui"];
}

export async function installPinnedLoader(platform: ForgePlatform, version: string, directory: string, java: string, prepare?: (staging: string) => Promise<void>): Promise<void> {
  const pin = getPinnedLoader(platform, version);
  if (!pin) throw new Error(`Unsupported ${platform} Minecraft version ${version}`);
  return installLoader(loaderRelease(platform, version, pin.loaderVersion), directory, java, prepare);
}

export async function resolveInstalledLoader(directory: string, platform: ForgePlatform, version: string): Promise<LoaderRelease | null> {
  let raw: string;
  try { raw = await fs.readFile(path.join(directory, receipt), "utf8"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    const pin = getPinnedLoader(platform, version);
    return pin ? loaderRelease(platform, version, pin.loaderVersion) : null;
  }
  const saved = JSON.parse(raw);
  if (saved?.platform !== platform || saved.minecraftVersion !== version || typeof saved.loaderVersion !== "string") throw new Error("Installed loader does not match server configuration");
  return loaderRelease(platform, version, saved.loaderVersion);
}

export async function installLoader(release: LoaderRelease, directory: string, java: string, prepare?: (staging: string) => Promise<void>): Promise<void> {
  const { platform, minecraftVersion, loaderVersion, url, argfile } = loaderRelease(release.platform, release.minecraftVersion, release.loaderVersion);
  const pinned = getPinnedLoader(platform, minecraftVersion);
  const sha256 = pinned?.loaderVersion === loaderVersion ? pinned.sha256 : await fetchChecksum(url);
  directory = path.resolve(directory);
  await fs.mkdir(directory, { recursive: true });
  if (!(await fs.lstat(directory)).isDirectory() || (await fs.readdir(directory)).length !== 0) {
    throw new Error("Loader installation requires an empty server directory");
  }
  // The target may be a Docker bind mount and its parent may not be writable.
  const staging = path.join(directory, ".loader-install");
  await fs.mkdir(staging, { mode: 0o700 });
  const moved: string[] = [];
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(120_000), redirect: "error" });
    if (!response.ok) throw new Error(`Installer download failed: HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (crypto.createHash("sha256").update(bytes).digest("hex") !== sha256) throw new Error("Installer SHA-256 mismatch");
    const installer = path.join(staging, "loader-installer.jar");
    await fs.writeFile(installer, bytes, { flag: "wx" });
    await promisify(execFile)(java, ["-jar", installer, "--installServer"], { cwd: staging, timeout: 600_000, maxBuffer: 8 * 1024 * 1024 });
    if (!(await fs.lstat(path.join(staging, argfile))).isFile()) throw new Error("Installer did not produce the expected Unix argfile");
    await fs.unlink(installer);
    await prepare?.(staging);
    await fs.writeFile(path.join(staging, receipt), JSON.stringify({ platform, minecraftVersion, loaderVersion, sha256 }) + "\n", { flag: "wx" });
    if ((await fs.readdir(directory)).some((entry) => entry !== ".loader-install")) {
      throw new Error("The server directory is no longer empty; installation was not published.");
    }
    const entries = (await fs.readdir(staging)).sort((a, b) => Number(a === "libraries") - Number(b === "libraries"));
    for (const entry of entries) {
      await fs.rename(path.join(staging, entry), path.join(directory, entry));
      moved.push(entry);
    }
  } catch (error) {
    for (const entry of moved.reverse()) await fs.rename(path.join(directory, entry), path.join(staging, entry));
    throw error;
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
}

async function fetchChecksum(url: string): Promise<string> {
  const response = await fetch(url + ".sha256", { signal: AbortSignal.timeout(8000), redirect: "error" });
  if (!response.ok) throw new Error("Loader SHA-256 metadata unavailable (HTTP " + response.status + ")");
  const checksum = (await response.text()).trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(checksum)) throw new Error("Invalid loader SHA-256 metadata");
  return checksum;
}
