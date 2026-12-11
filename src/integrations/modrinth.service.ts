import fs from "fs/promises";
import path from "path";
import { logger } from "../core/logger";

export interface ModrinthSearchResult {
  slug: string;
  title: string;
  description: string;
  downloads: number;
  iconUrl?: string;
  projectType: string;
}

export interface ModrinthVersionFile {
  url: string;
  filename: string;
  primary: boolean;
  size: number;
}

export interface ModrinthVersion {
  id: string;
  projectId: string;
  versionNumber: string;
  gameVersions: string[];
  loaders: string[];
  files: ModrinthVersionFile[];
}

export class ModrinthService {
  private readonly userAgent = "mc-bot/4.0.0 (https://github.com/slogiker/mc-bot)";

  constructor(private readonly baseUrl: string = "https://api.modrinth.com/v2") {}

  async search(
    query: string,
    limit = 10,
    platform?: string,
    timeoutMs = 5000
  ): Promise<ModrinthSearchResult[]> {
    const params = new URLSearchParams({
      query: query.trim(),
      limit: String(limit),
    });

    if (platform) {
      const facets: string[][] = [];
      if (platform === "paper") {
        facets.push(["categories:paper", "categories:spigot", "categories:bukkit"]);
      } else if (platform === "fabric" || platform === "forge" || platform === "neoforge") {
        facets.push([`categories:${platform}`]);
      }
      if (facets.length > 0) {
        params.append("facets", JSON.stringify(facets));
      }
    }

    const url = `${this.baseUrl}/search?${params.toString()}`;

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      const res = await fetch(url, {
        headers: { "User-Agent": this.userAgent },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!res.ok) {
        throw new Error(`Modrinth search failed with status ${res.status}`);
      }

      const data = (await res.json()) as { hits: any[] };
      return (data.hits || []).map((hit: any) => ({
        slug: hit.slug,
        title: hit.title,
        description: hit.description,
        downloads: hit.downloads,
        iconUrl: hit.icon_url,
        projectType: hit.project_type,
      }));
    } catch (err: any) {
      logger.error(`Modrinth search failed for '${query}':`, err);
      throw err;
    }
  }

  async getVersions(
    projectSlug: string,
    gameVersion?: string,
    loader?: string,
    timeoutMs = 5000
  ): Promise<ModrinthVersion[]> {
    const params = new URLSearchParams();
    if (gameVersion) {
      params.append("game_versions", JSON.stringify([gameVersion]));
    }
    if (loader) {
      params.append("loaders", JSON.stringify([loader.toLowerCase()]));
    }

    const queryStr = params.toString() ? `?${params.toString()}` : "";
    const url = `${this.baseUrl}/project/${encodeURIComponent(projectSlug)}/version${queryStr}`;

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      const res = await fetch(url, {
        headers: { "User-Agent": this.userAgent },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!res.ok) {
        throw new Error(`Modrinth getVersions for '${projectSlug}' failed with status ${res.status}`);
      }

      const data = (await res.json()) as any[];
      return data.map((v: any) => ({
        id: v.id,
        projectId: v.project_id,
        versionNumber: v.version_number,
        gameVersions: v.game_versions || [],
        loaders: v.loaders || [],
        files: (v.files || []).map((f: any) => ({
          url: f.url,
          filename: f.filename,
          primary: Boolean(f.primary),
          size: f.size,
        })),
      }));
    } catch (err: any) {
      logger.error(`Modrinth getVersions failed for '${projectSlug}':`, err);
      throw err;
    }
  }

  async downloadFile(fileUrl: string, destPath: string, timeoutMs = 30000): Promise<void> {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      const res = await fetch(fileUrl, {
        headers: { "User-Agent": this.userAgent },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!res.ok) {
        throw new Error(`Download failed with status ${res.status}`);
      }

      const buffer = await res.arrayBuffer();
      await fs.mkdir(path.dirname(destPath), { recursive: true });
      await fs.writeFile(destPath, Buffer.from(buffer));
      logger.info(`ModrinthService: Downloaded file to ${destPath}`);
    } catch (err: any) {
      logger.error(`ModrinthService: Failed to download from ${fileUrl}:`, err);
      throw err;
    }
  }
}

export const modrinthService = new ModrinthService();
