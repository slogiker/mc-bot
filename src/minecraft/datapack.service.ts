import * as fs from "node:fs/promises";
import * as path from "node:path";
import { logger } from "../core/logger";
import { IConfigService } from "../config";

const supportedPackFormats: Readonly<Record<string, number>> = {
  "1.20": 15, "1.20.1": 15, "1.20.2": 18, "1.20.3": 26, "1.20.4": 26,
  "1.20.5": 41, "1.20.6": 41,
  "1.21": 48, "1.21.1": 48, "1.21.2": 57, "1.21.3": 57, "1.21.4": 61,
  "1.21.5": 71, "1.21.6": 80, "1.21.7": 81, "1.21.8": 81,
  "26.4": 129
};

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
      const packFormat = version ? supportedPackFormats[version] : undefined;
      if (!packFormat) {
        logger.info("Datapack installation skipped for this unrecognized Minecraft version. Saved player statistics are still available.");
        return false;
      }
      const world = path.resolve(serverDir, await this.configService.getWorldFolder());
      if (!world.startsWith(path.resolve(serverDir) + path.sep)) {
        throw new Error("The configured world directory must be inside the Minecraft server directory.");
      }
      const datapackDir = path.join(world, "datapacks", "mc-bot");
      const functionsFolder = packFormat >= 48 ? "function" : "functions";

      const tagsDir = path.join(datapackDir, "data", "minecraft", "tags", functionsFolder);
      const functionsDir = path.join(datapackDir, "data", "mcbot", functionsFolder);

      await fs.mkdir(tagsDir, { recursive: true });
      await fs.mkdir(functionsDir, { recursive: true });

      // 2. pack.mcmeta
      const mcmetaContent = JSON.stringify(
        {
          pack: {
            ...(packFormat >= 82 ? { min_format: [packFormat, 0], max_format: [packFormat, 0] }
              : { pack_format: packFormat }),
            description: "MC-Bot live statistics and telemetry helper"
          }
        },
        null,
        2
      );
      await fs.writeFile(path.join(datapackDir, "pack.mcmeta"), mcmetaContent, "utf8");

      // 3. load.json function tag
      const loadTagContent = JSON.stringify(
        {
          values: ["mcbot:load"]
        },
        null,
        2
      );
      await fs.writeFile(path.join(tagsDir, "load.json"), loadTagContent, "utf8");

      // 4. load.mcfunction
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
