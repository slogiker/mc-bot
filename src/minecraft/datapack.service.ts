import * as fs from "node:fs/promises";
import * as path from "node:path";
import { logger } from "../core/logger";
import { IConfigService } from "../config";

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
      const worldFolder = await this.configService.getWorldFolder();
      const datapackDir = path.join(serverDir, worldFolder, "datapacks", "mc-bot");

      // 1. Create directories
      const tagsDir = path.join(datapackDir, "data", "minecraft", "tags", "function");
      const functionsDir = path.join(datapackDir, "data", "mcbot", "function");

      await fs.mkdir(tagsDir, { recursive: true });
      await fs.mkdir(functionsDir, { recursive: true });

      // 2. pack.mcmeta
      const mcmetaContent = JSON.stringify(
        {
          pack: {
            pack_format: 48,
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
        "scoreboard objectives add mcbot_kills totalKillCount \"Kills\"",
        "scoreboard objectives add mcbot_playtime custom:play_time \"Playtime\"",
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
