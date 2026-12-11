import { logger } from "../core/logger";
import { loaderCatalog } from "./loader-catalog";

const fabricMeta = "https://meta.fabricmc.net/v2/versions";

interface FabricVersion {
  version: string;
  stable: boolean;
}

interface VersionCache {
  versions: string[];
  timestamp: number;
}

export class VersionService {
  private cache: Record<string, VersionCache> = {};
  private readonly cacheTtlMs = 3600 * 1000; // 1 hour

  private readonly mojangManifestUrl =
    "https://launchermeta.mojang.com/mc/game/version_manifest.json";

  private readonly paperApiUrl = "https://fill.papermc.io/v3/projects/paper";

  private readonly fallbackVersions: Record<string, string[]> = {
    paper: ["1.21.4", "1.21.3", "1.21.1", "1.20.6", "1.20.4", "1.20.2", "1.19.4"],
    vanilla: ["1.21.4", "1.21.3", "1.21.1", "1.20.6", "1.20.4", "1.20.2", "1.19.4"],
    fabric: ["1.21.4", "1.21.3", "1.21.1", "1.20.6", "1.20.4", "1.20.2", "1.19.4"],
  };

  async getVersions(
    platform: "paper" | "vanilla" | "fabric" | "forge" | "neoforge",
    limit = 5,
    forceFresh = false
  ): Promise<string[]> {
    const all = await this.getAllVersions(platform, forceFresh);
    return limit ? all.slice(0, limit) : all;
  }

  async getAllVersions(
    platform: "paper" | "vanilla" | "fabric" | "forge" | "neoforge",
    forceFresh = false
  ): Promise<string[]> {
    if (platform === "forge" || platform === "neoforge") return loaderCatalog.versions(platform);
    const cached = this.cache[platform];
    const now = Date.now();

    if (!forceFresh && cached && now - cached.timestamp < this.cacheTtlMs) {
      return cached.versions;
    }

    try {
      let versions: string[] = [];
      if (platform === "paper") {
        versions = await this.fetchPaperVersions();
      } else if (platform === "fabric") {
        const response = await fetch(`${fabricMeta}/game`, { signal: AbortSignal.timeout(6000) });
        if (response.ok) {
          const releases = await response.json() as FabricVersion[];
          versions = releases.filter((release) => release.stable).map((release) => release.version);
        }
      } else {
        versions = await this.fetchVanillaVersions();
      }

      if (versions.length > 0) {
        this.cache[platform] = {
          versions,
          timestamp: now,
        };
        return versions;
      }
    } catch (err: any) {
      logger.warn(`VersionService: Failed to fetch online versions for ${platform}: ${err.message}`);
    }

    // Return stale cache if available
    if (this.cache[platform]?.versions) {
      logger.info(`VersionService: Using cached versions for ${platform}.`);
      return this.cache[platform]!.versions;
    }

    // Return hardcoded fallbacks
    logger.info(`VersionService: Using static fallback versions for ${platform}.`);
    return this.fallbackVersions[platform] || [];
  }

  private async fetchPaperVersions(): Promise<string[]> {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);

      const res = await fetch(this.paperApiUrl, {
        headers: { "User-Agent": "mc-bot/4.0.0 (https://github.com/slogiker/mc-bot)" },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = await res.json() as { versions?: string[] | Record<string, string[]> };
        const versions = Array.isArray(data.versions) ? data.versions : Object.values(data.versions ?? {}).flat();
        const releases = versions.filter((version) => /^\d+(?:\.\d+)+$/.test(version));
        if (releases.length > 0) {
          return releases.sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
        }
      }
    } catch {
      // ignore, proceed to fallback
    }

    // If Paper API is sunset/down, fall back to vanilla releases (most paper versions match vanilla)
    const vanillaVersions = await this.fetchVanillaVersions();
    return vanillaVersions.length > 0 ? vanillaVersions : this.fallbackVersions.paper || [];
  }

  private async fetchVanillaVersions(): Promise<string[]> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);

    const res = await fetch(this.mojangManifestUrl, {
      headers: { "User-Agent": "mc-bot/4.0.0" },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      throw new Error(`Mojang version manifest failed with status ${res.status}`);
    }

    const data = (await res.json()) as { versions: Array<{ id: string; type: string }> };
    return data.versions
      .filter((v) => v.type === "release")
      .map((v) => v.id);
  }

  async getDownloadUrl(platform: string, version: string): Promise<string | null> {
    if (platform === "forge" || platform === "neoforge") return (await loaderCatalog.resolve(platform, version))?.url ?? null;
    const versionPath = encodeURIComponent(version);
    if (platform === "paper") {
      const response = await fetch(`${this.paperApiUrl}/versions/${versionPath}/builds`, {
        headers: { "User-Agent": "mc-bot/4.0.0 (https://github.com/slogiker/mc-bot)" },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) return null;
      const builds = await response.json() as Array<{
        channel: string;
        downloads: { "server:default"?: { url: string } };
      }>;
      return builds.find((build) => build.channel === "STABLE" && build.downloads["server:default"])
        ?.downloads["server:default"]?.url ?? null;
    }
    if (platform === "vanilla") {
      const manifest = await fetch(this.mojangManifestUrl, { signal: AbortSignal.timeout(10_000) });
      if (!manifest.ok) return null;
      const data = await manifest.json() as { versions: Array<{ id: string; url: string }> };
      const entry = data.versions.find(({ id }) => id === version);
      if (!entry) return null;
      const metadata = await fetch(entry.url, { signal: AbortSignal.timeout(10_000) });
      if (!metadata.ok) return null;
      const release = await metadata.json() as { downloads?: { server?: { url: string } } };
      return release.downloads?.server?.url ?? null;
    }
    if (platform === "fabric") {
      const request = { signal: AbortSignal.timeout(10_000) };
      const [loaders, installers] = await Promise.all([
        fetch(`${fabricMeta}/loader/${versionPath}`, request),
        fetch(`${fabricMeta}/installer`, request)
      ]);
      if (!loaders.ok || !installers.ok) return null;
      const availableLoaders = await loaders.json() as Array<{ loader: FabricVersion }>;
      const availableInstallers = await installers.json() as FabricVersion[];
      const loader = availableLoaders.find((entry) => entry.loader.stable)?.loader.version;
      const installer = availableInstallers.find((entry) => entry.stable)?.version;
      if (!loader || !installer) return null;
      return `${fabricMeta}/loader/${versionPath}/${encodeURIComponent(loader)}/${encodeURIComponent(installer)}/server/jar`;
    }
    return null;
  }
}

export const versionService = new VersionService();
