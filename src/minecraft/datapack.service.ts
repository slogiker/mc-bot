import * as fs from "node:fs/promises";
import * as path from "node:path";
import { logger } from "../core/logger";
import { IConfigService } from "../config";

/**
 * Data pack metadata per Minecraft release.
 *
 * `data` is the data pack version taken from the official server bundle's
 * `version.json`. `minor` is set only for releases that accept the split
 * `min_format`/`max_format` metadata (introduced in 1.21.9); earlier releases
 * reject an unknown `pack.mcmeta` shape and drop the pack, so they must use the
 * single integer `pack_format`. The function directory was renamed from
 * `functions` to `function` in 1.21.
 */
interface PackFormat {
  data: number;
  minor?: number;
  folder: "function" | "functions";
}

const packFormats: Readonly<Record<string, PackFormat>> = {
  "1.16.5": { data: 6, folder: "functions" },
  "1.17": { data: 7, folder: "functions" },
  "1.17.1": { data: 7, folder: "functions" },
  "1.18": { data: 8, folder: "functions" },
  "1.18.1": { data: 8, folder: "functions" },
  "1.18.2": { data: 9, folder: "functions" },
  "1.19": { data: 10, folder: "functions" },
  "1.19.1": { data: 10, folder: "functions" },
  "1.19.2": { data: 10, folder: "functions" },
  "1.19.3": { data: 12, folder: "functions" },
  "1.19.4": { data: 12, folder: "functions" },
  "1.20": { data: 15, folder: "functions" },
  "1.20.1": { data: 15, folder: "functions" },
  "1.20.2": { data: 18, folder: "functions" },
  "1.20.3": { data: 26, folder: "functions" },
  "1.20.4": { data: 26, folder: "functions" },
  "1.20.5": { data: 41, folder: "functions" },
  "1.20.6": { data: 41, folder: "functions" },
  "1.21": { data: 48, folder: "function" },
  "1.21.1": { data: 48, folder: "function" },
  "1.21.2": { data: 57, folder: "function" },
  "1.21.3": { data: 57, folder: "function" },
  "1.21.4": { data: 61, folder: "function" },
  "1.21.5": { data: 71, folder: "function" },
  "1.21.6": { data: 80, folder: "function" },
  "1.21.7": { data: 81, folder: "function" },
  "1.21.8": { data: 81, folder: "function" },
  "1.21.9": { data: 88, minor: 0, folder: "function" },
  "1.21.10": { data: 88, minor: 0, folder: "function" },
  "1.21.11": { data: 94, minor: 1, folder: "function" },
  "26.1": { data: 101, minor: 1, folder: "function" },
  "26.1.1": { data: 101, minor: 1, folder: "function" },
  "26.1.2": { data: 101, minor: 1, folder: "function" },
  "26.2": { data: 107, minor: 1, folder: "function" },
  "26.3": { data: 121, minor: 0, folder: "function" },
  "26.4": { data: 129, minor: 0, folder: "function" }
};

export function packMetadata(version: string): Record<string, unknown> | null {
  const format = packFormats[version];
  if (!format) return null;
  return format.minor === undefined
    ? { pack_format: format.data }
    : { min_format: [format.data, format.minor], max_format: [format.data, format.minor] };
}

export class DatapackService {
  constructor(
    private readonly configService: IConfigService,
    private readonly projectRoot: string = process.cwd()
  ) {}

  private getServerDir(): string {
    const botConfig = this.configService.getBotConfig();
    const serverDir = botConfig.server_directory || "./mc-server";
    return path.isAbsolute(serverDir) ? serverDir : path.join(this.projectRoot, serverDir);
  }

  /**
   * Ensures the lightweight mc-bot telemetry datapack is installed in the active world.
   */
  public async ensureDatapackInstalled(): Promise<boolean> {
    if (this.configService.isSimulationMode()) {
      logger.info("Ghost Mode: Skipping datapack installation to preserve filesystem isolation.");
      return true;
    }

    try {
      const serverDir = this.getServerDir();
      const version = this.configService.getBotConfig().installed_version;
      const format = version ? packFormats[version] : undefined;
      if (!version || !format) {
        logger.info("Datapack installation skipped for this unrecognized Minecraft version. Saved player statistics are still available.");
        return false;
      }
      const world = path.resolve(serverDir, await this.configService.getWorldFolder());
      if (!world.startsWith(path.resolve(serverDir) + path.sep)) {
        throw new Error("The configured world directory must be inside the Minecraft server directory.");
      }
      const datapackDir = path.join(world, "datapacks", "mc-bot");
      const tagsDir = path.join(datapackDir, "data", "minecraft", "tags", format.folder);
      const functionsDir = path.join(datapackDir, "data", "mcbot", format.folder);

      await fs.mkdir(tagsDir, { recursive: true });
      await fs.mkdir(functionsDir, { recursive: true });

      const mcmetaContent = JSON.stringify(
        {
          pack: {
            ...packMetadata(version),
            description: "MC-Bot live statistics and telemetry helper"
          }
        },
        null,
        2
      );
      await fs.writeFile(path.join(datapackDir, "pack.mcmeta"), mcmetaContent, "utf8");

      const loadTagContent = JSON.stringify(
        {
          values: ["mcbot:load"]
        },
        null,
        2
      );
      await fs.writeFile(path.join(tagsDir, "load.json"), loadTagContent, "utf8");

      const loadFunctionLines = [
        "# MC-Bot auto-generated scoreboard setup",
        "scoreboard objectives add mcbot_deaths deathCount \"Deaths\"",
        "scoreboard objectives add mcbot_kills totalKillCount \"Total kills\"",
        "scoreboard objectives add mcbot_playtime minecraft.custom:minecraft.play_time \"Playtime\"",
        ""
      ].join("\n");

      await fs.writeFile(path.join(functionsDir, "load.mcfunction"), loadFunctionLines, "utf8");

      logger.info(`DatapackService: mc-bot telemetry datapack installed at ${datapackDir}`);
      return true;
    } catch (err: any) {
      // If server directory or world doesn't exist yet (e.g. before initial server install), log info and continue
      logger.info(`DatapackService: Note - World not initialized yet, datapack installation deferred (${err.message}).`);
      return false;
    }
  }
}
