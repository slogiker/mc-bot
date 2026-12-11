import { createHash } from "node:crypto";

const manifest = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
export class MinecraftJavaMetadata {
  private readonly cache = new Map<string, number>();
  constructor(private readonly request: typeof fetch = (url, init) => fetch(url, init)) {}

  async major(version: string): Promise<number | null> {
    const cached = this.cache.get(version);
    if (cached) return cached;
    const options = { signal: AbortSignal.timeout(6000), redirect: "error" } as const;
    const index = await this.request(manifest, options);
    if (!index.ok) throw new Error("Minecraft release metadata is unavailable");
    const data = await index.json() as { versions?: Array<{ id: string; url: string; sha1: string }> };
    const entry = data.versions?.find((item) => item.id === version);
    if (!entry || !/^[a-f0-9]{40}$/.test(entry.sha1)) return null;
    const url = new URL(entry.url);
    if (url.origin !== "https://piston-meta.mojang.com" || !url.pathname.startsWith(`/v1/packages/${entry.sha1}/`) || url.username || url.password) return null;
    const response = await this.request(url.href, options);
    if (!response.ok) throw new Error("Minecraft version metadata is unavailable");
    const bytes = Buffer.from(await response.arrayBuffer());
    if (createHash("sha1").update(bytes).digest("hex") !== entry.sha1) throw new Error("Minecraft version metadata checksum mismatch");
    const release = JSON.parse(bytes.toString("utf8")) as { id?: string; javaVersion?: { majorVersion?: number } };
    const major = release.javaVersion?.majorVersion;
    if (release.id !== version || typeof major !== "number" || !Number.isInteger(major) || major < 8 || major > 99) return null;
    this.cache.set(version, major);
    return major;
  }
}

export const minecraftJavaMetadata = new MinecraftJavaMetadata();
