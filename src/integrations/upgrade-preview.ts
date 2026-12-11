import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";

const platformLoaders: Readonly<Record<string, string[]>> = Object.freeze({
  vanilla: [], paper: ["paper", "spigot", "bukkit"], fabric: ["fabric"], forge: ["forge"], neoforge: ["neoforge"],
});
export const upgradeVersionPattern = /^\d{1,3}(?:\.\d{1,3}){1,2}$/;
const maxAddons = 256;
const maxBytes = 2 * 1024 ** 3;

export type AddonLookup = (hashes: string[], loaders: string[], target: string) => Promise<Record<string, unknown>>;
export type UpgradeAddon = { installedFile: string } & (
  { status: "candidate"; candidateFile: string; candidateVersion: string } |
  { status: "blocked" | "review"; reason: string }
);
export interface UpgradePreview { targetVersion: string; platform: string; blocked: boolean; addons: UpgradeAddon[] }

const lookupModrinth: AddonLookup = async (hashes, loaders, target) => {
  const response = await fetch("https://api.modrinth.com/v2/version_files/update", {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": "mc-bot/4.0.0 (github.com/slogiker/mc-bot)" },
    body: JSON.stringify({ hashes, loaders, game_versions: [target], algorithm: "sha512", version_types: ["release"] }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error("Modrinth could not check the installed add-ons.");
  const value: unknown = await response.json();
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Modrinth returned an invalid response.");
  return value as Record<string, unknown>;
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

function classify(installedFile: string, value: unknown, target: string, loaders: string[]): UpgradeAddon {
  const item = record(value);
  if (item.version_type !== "release" || !Array.isArray(item.game_versions) || !item.game_versions.includes(target) ||
    !Array.isArray(item.loaders) || !loaders.some((loader) => (item.loaders as unknown[]).includes(loader))) {
    return { installedFile, status: "blocked", reason: "No matching release resolved by installed file hash. Check this add-on manually." };
  }
  const files = Array.isArray(item.files) ? item.files.map(record).filter((file) => file.primary === true) : [];
  const file = files[0];
  if (files.length !== 1 || typeof file?.filename !== "string" || !/^[\w.()+ -]{1,155}\.jar$/i.test(file.filename) ||
    !/^[a-f0-9]{128}$/i.test(String(record(file.hashes).sha512 ?? "")) || typeof item.version_number !== "string") {
    return { installedFile, status: "blocked", reason: "The release does not provide a single identifiable primary JAR." };
  }
  if (!Array.isArray(item.dependencies) || item.dependencies.some((dependency) => ["required", "incompatible"].includes(String(record(dependency).dependency_type)))) {
    return { installedFile, status: "review", reason: "Dependencies or conflicts must be resolved before updating." };
  }
  return { installedFile, status: "candidate", candidateFile: file.filename, candidateVersion: item.version_number };
}

/** Reject JAR-only changes when the coordinated add-on updater is unavailable. */
export async function assertJarOnlyAllowed(directory: string): Promise<void> {
  for (const name of ["mods", "plugins"]) {
    const folder = join(directory, name);
    const stats = await lstat(folder).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    });
    if (stats && (!stats.isDirectory() || (await readdir(folder)).some((file) => /\.jar$/i.test(file)))) {
      throw new Error("This server has add-ons. JAR-only replacement is disabled; update the add-ons and world together using a backed-up test server.");
    }
  }
}

/** Read-only: report candidates, not a guarantee of server startup or a permission to install. */
export async function previewUpgrade(directory: string, platform: string, targetVersion: string, lookup = lookupModrinth): Promise<UpgradePreview> {
  const loaders = Object.hasOwn(platformLoaders, platform) ? platformLoaders[platform] : undefined;
  if (!loaders || !upgradeVersionPattern.test(targetVersion)) throw new Error("Unsupported platform or Minecraft version.");
  const addons: UpgradeAddon[] = [];
  if (!loaders.length) return { targetVersion, platform, blocked: false, addons };
  const folder = join(directory, platform === "paper" ? "plugins" : "mods");
  const folderStat = await lstat(folder).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  });
  if (!folderStat) return { targetVersion, platform, blocked: false, addons };
  if (!folderStat.isDirectory()) throw new Error("The add-on folder must be a regular directory.");
  const names = (await readdir(folder)).filter((name) => /\.jar$/i.test(name)).sort();
  if (names.length > maxAddons) throw new Error("Too many add-ons for an automatic preview.");
  const hashes = new Map<string, string>();
  const irregular = new Set<string>();
  let bytes = 0;
  for (const name of names) {
    const path = join(folder, name);
    const stats = await lstat(path);
    if (!stats.isFile()) { irregular.add(name); continue; }
    bytes += stats.size;
    if (bytes > maxBytes) throw new Error("Installed add-ons exceed the preview size limit.");
    const hash = createHash("sha512");
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    hashes.set(name, hash.digest("hex"));
  }
  const candidates = hashes.size ? await lookup([...new Set(hashes.values())], loaders, targetVersion) : {};
  for (const name of names) {
    addons.push(irregular.has(name)
      ? { installedFile: name, status: "blocked", reason: "This entry is not a regular file." }
      : classify(name, candidates[hashes.get(name)!], targetVersion, loaders));
  }
  // Two installed files pointing at the same output cannot safely become one file.
  const counts = new Map<string, number>();
  for (const addon of addons) if (addon.status === "candidate") {
    const name = addon.candidateFile.toLowerCase();
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const checked = addons.map((addon): UpgradeAddon => addon.status === "candidate" && counts.get(addon.candidateFile.toLowerCase())! > 1
    ? { installedFile: addon.installedFile, status: "blocked", reason: "Multiple installed add-ons resolve to the same replacement file." } : addon);
  return { targetVersion, platform, blocked: checked.some((addon) => addon.status !== "candidate"), addons: checked };
}
