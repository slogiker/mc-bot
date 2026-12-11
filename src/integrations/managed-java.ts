import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

const run = promisify(execFile);
const maxBytes = 256 * 1024 * 1024;
interface JavaPackage { link: string; checksum: string; size: number }

export function selectTemurinPackage(data: unknown, major: number): JavaPackage {
  const pkg = (Array.isArray(data) ? data[0]?.binary?.package : null) as JavaPackage | null;
  if (pkg && typeof pkg.link === "string" && typeof pkg.checksum === "string" && /^[a-f0-9]{64}$/.test(pkg.checksum) && Number.isSafeInteger(pkg.size) && pkg.size > 0 && pkg.size <= maxBytes) {
    const url = new URL(pkg.link);
    if (url.origin === "https://github.com" && !url.username && !url.password && url.pathname.startsWith(`/adoptium/temurin${major}-binaries/releases/download/`) && url.pathname.endsWith(".tar.gz") && !url.search && !url.hash) {
      return { link: url.href, size: pkg.size, checksum: pkg.checksum };
    }
  }
  throw new Error(`No verified Temurin Java ${major} package for this platform`);
}

export async function javaMajor(executable: string): Promise<number | null> {
  try {
    const { stdout, stderr } = await run(executable, ["-version"], { timeout: 5000, maxBuffer: 64 * 1024 });
    const version = /(?:java|openjdk) version "(?:1\.)?(\d+)(?=[._+"-])/.exec(stdout + stderr);
    return version ? Number(version[1]) : null;
  } catch { return null; }
}

const installs = new Map<string, Promise<string>>();
export async function acquireJava(destination: string, major: number): Promise<string> {
  const key = path.resolve(destination);
  const current = installs.get(key);
  if (current) return current;
  const pending = install(key, major);
  installs.set(key, pending);
  try { return await pending; } finally { installs.delete(key); }
}

async function install(destination: string, major: number): Promise<string> {
  const architecture = { x64: "x64", arm64: "aarch64" }[process.arch as "x64" | "arm64"];
  if (process.platform !== "linux" || !architecture) throw new Error(`Set JAVA_PATH to a compatible Java ${major} executable; automatic installation is only available on Linux x64 and arm64.`);
  const bin = path.join(destination, "bin", "java");
  if (await javaMajor(bin) === major) return bin;
  const params = new URLSearchParams({ architecture, os: "linux", image_type: "jre", vendor: "eclipse" });
  const metadata = await fetch(`https://api.adoptium.net/v3/assets/latest/${major}/hotspot?${params}`, { signal: AbortSignal.timeout(10000), redirect: "error" });
  if (!metadata.ok) throw new Error(`Temurin metadata returned HTTP ${metadata.status}`);
  const pkg = selectTemurinPackage(await metadata.json(), major);
  const parent = path.dirname(destination);
  await fs.mkdir(parent, { recursive: true });
  const temporary = await fs.mkdtemp(path.join(parent, ".runtime-"));
  try {
    const archive = path.join(temporary, "java.tar.gz");
    const root = path.join(temporary, "runtime");
    const response = await fetch(pkg.link, { signal: AbortSignal.timeout(180000) });
    const origin = new URL(response.url).origin;
    if (!response.ok || !response.body || !["https://github.com", "https://release-assets.githubusercontent.com"].includes(origin)) throw new Error("Temurin download unavailable");
    let size = 0;
    const hash = createHash("sha256");
    await pipeline(Readable.fromWeb(response.body as never), async function* (source) {
      for await (const chunk of source) {
        size += chunk.length;
        if (size > pkg.size) throw new Error("Temurin download exceeds expected size");
        hash.update(chunk);
        yield chunk;
      }
    }, createWriteStream(archive, { flags: "wx", mode: 0o600 }));
    if (size !== pkg.size || hash.digest("hex") !== pkg.checksum) throw new Error("Temurin download integrity check failed");
    await fs.mkdir(root);
    // Extract only the verified vendor artifact, into a private, disposable directory.
    await run("tar", ["-xzf", archive, "-C", root, "--strip-components=1", "--no-same-owner", "--no-same-permissions"], { timeout: 90000 });
    if (await javaMajor(path.join(root, "bin", "java")) !== major) throw new Error("Downloaded Java executable does not match the required major version");
    try { await fs.rename(root, destination); }
    catch (error) { if (await javaMajor(bin) !== major) throw error; }
    return bin;
  } finally { await fs.rm(temporary, { recursive: true, force: true }); }
}
