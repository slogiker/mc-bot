import { logger } from "../core/logger";

interface VersionCache {
  versions: string[];
  timestamp: number;
}

export class VersionService {
  private cache: Record<string, VersionCache> = {};
  private readonly cacheTtlMs = 3600 * 1000; // 1 hour

  private readonly mojangeManifestUrl =
    "https://launchermeta.mojang.com/mc/game/version_manifest.json";

  private readonly paperApiUrl = "https://fill.papermc.io/v3/projects/paper";

  private readonly fallbackVersions: Record<string, string[]> = {
    paper: ["1.21.4", "1.21.3", "1.21.1", "1.20.6", "1.20.4", "1.20.2", "1.19.4"],
    vanilla: ["1.21.4", "1.21.3", "1.21.1", "1.20.6", "1.20.4", "1.20.2", "1.19.4"],
    fabric: ["1.21.4", "1.21.3", "1.21.1", "1.20.6", "1.20.4", "1.20.2", "1.19.4"],
  };

  async getVersions(
    platform: "paper" | "vanilla" | "fabric",
    limit = 5,
    forceFresh = false
  ): Promise<string[]> {
    const all = await this.getAllVersions(platform, forceFresh);
    return limit ? all.slice(0, limit) : all;
  }

  async getAllVersions(
    platform: "paper" | "vanilla" | "fabric",
    forceFresh = false
  ): Promise<string[]> {
    const cached = this.cache[platform];
    const now = Date.now();

    if (!forceFresh && cached && now - cached.timestamp < this.cacheTtlMs) {
      return cached.versions;
    }

    try {
      let versions: string[] = [];
      if (platform === "paper") {
        versions = await this.fetchPaperVersions();
      } else if (platform === "vanilla" || platform === "fabric") {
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
        const data = (await res.json()) as any;
        const versions = data.versions || Object.keys(data.versions || {});
        if (Array.isArray(versions) && versions.length > 0) {
          return versions.reverse();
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

    const res = await fetch(this.mojangeManifestUrl, {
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
    if (platform === "paper") {
      return `https://fill.papermc.io/v3/projects/paper/versions/${version}/builds/latest/downloads/paper-${version}-latest.jar`;
    }
    if (platform === "vanilla") {
      return `https://serverjars.com/api/fetchJar/vanilla/${version}`;
    }
    if (platform === "fabric") {
      return `https://meta.fabricmc.net/v2/versions/loader/${version}/0.15.11/1.0.1/server/jar`;
    }
    return null;
  }
}

export const versionService = new VersionService();
