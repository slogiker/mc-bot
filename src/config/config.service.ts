import fs from "fs/promises";
import path from "path";
import {
  UserConfig,
  BotConfig,
  EnvConfig,
  IConfigService,
} from "./types";

export { IConfigService };
import {
  UserConfigSchema,
  BotConfigSchema,
  EnvConfigSchema,
  DEFAULT_PERMISSIONS,
} from "./schemas";
import { ConfigStorage } from "./storage";
import { logger } from "../core/logger";

import type { BotDatabase } from "../storage/bot-database";

export class ConfigService implements IConfigService {
  private userConfig!: UserConfig;
  private botConfig!: BotConfig;
  private envConfig!: EnvConfig;
  private simulationMode = false;

  private readonly userStorage: ConfigStorage<UserConfig>;
  private readonly botStorage: ConfigStorage<BotConfig>;

  // Simple promise queue for atomic mutations
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(
    private readonly projectRoot = process.cwd(),
    private readonly database?: BotDatabase
  ) {
    const dataDir = path.join(this.projectRoot, "data");
    const userConfigFile = path.join(dataDir, "user_config.json");
    const botConfigFile = path.join(dataDir, "bot_config.json");

    this.userStorage = new ConfigStorage(
      userConfigFile,
      UserConfigSchema,
      () => UserConfigSchema.parse({})
    );

    this.botStorage = new ConfigStorage(
      botConfigFile,
      BotConfigSchema,
      () => BotConfigSchema.parse({})
    );

    this.loadEnv();
  }

  private loadEnv(): void {
    const parsed = EnvConfigSchema.safeParse({
      botToken: process.env.DISCORD_TOKEN || process.env.BOT_TOKEN || "",
      rconPassword: process.env.RCON_PASSWORD || "",
      rconHost: process.env.RCON_HOST || "127.0.0.1",
      rconPort: process.env.RCON_PORT ? parseInt(process.env.RCON_PORT, 10) : 25575,
      enablePlayit: (process.env.ENABLE_PLAYIT || "true").toLowerCase() === "true",
      playitSecretKey: process.env.PLAYIT_SECRET_KEY,
      puid: process.env.PUID ? parseInt(process.env.PUID, 10) : 1000,
      pgid: process.env.PGID ? parseInt(process.env.PGID, 10) : 1000,
      logLevel: (process.env.LOG_LEVEL?.toUpperCase() as any) || "INFO",
    });

    if (parsed.success) {
      this.envConfig = parsed.data;
    } else {
      logger.warn(`Invalid environment variables: ${parsed.error.message}`);
      this.envConfig = EnvConfigSchema.parse({});
    }
  }

  async init(simulation = false): Promise<void> {
    this.simulationMode = simulation;
    if (this.database) {
      await this.reload();
      return;
    }
    await this.checkAndMigrateLegacy();

    this.userConfig = await this.userStorage.load(this.simulationMode);
    this.botConfig = await this.botStorage.load(this.simulationMode);

    logger.info("Configuration loaded and validated successfully.");
  }

  async reload(): Promise<void> {
    this.loadEnv();
    if (this.database) {
      this.userConfig = this.database.get("user_config", UserConfigSchema);
      this.botConfig = this.database.get("bot_config", BotConfigSchema);
      return;
    }
    this.userConfig = await this.userStorage.load(this.simulationMode);
    this.botConfig = await this.botStorage.load(this.simulationMode);
    logger.info("Configuration reloaded from disk.");
  }

  private async checkAndMigrateLegacy(): Promise<void> {
    const legacyPath = path.join(this.projectRoot, "config.json");
    const userConfigPath = path.join(this.projectRoot, "data", "user_config.json");

    const legacyExists = await fs
      .access(legacyPath)
      .then(() => true)
      .catch(() => false);
    const userConfigExists = await fs
      .access(userConfigPath)
      .then(() => true)
      .catch(() => false);

    if (legacyExists && !userConfigExists) {
      logger.info("Migrating legacy config.json to data/user_config.json and data/bot_config.json...");
      try {
        const raw = await fs.readFile(legacyPath, "utf-8");
        const old = JSON.parse(raw);

        const migratedUser = UserConfigSchema.parse({
          java_ram_min: old.java_xms || "2G",
          java_ram_max: old.java_xmx || "4G",
          backup_time: old.backup_time || "03:00",
          backup_keep_days: old.backup_retention_days || 7,
          restart_time: old.restart_time || "04:00",
          permissions: DEFAULT_PERMISSIONS,
        });

        const migratedBot = BotConfigSchema.parse({
          server_directory: old.server_directory || "./mc-server",
          guild_id: old.guild_id || null,
          command_channel_id: old.command_channel_id || null,
          log_channel_id: old.log_channel_id || null,
          debug_channel_id: old.debug_channel_id || null,
        });

        await this.userStorage.save(migratedUser);
        await this.botStorage.save(migratedBot);

        await fs.rename(legacyPath, `${legacyPath}.backup`);
        logger.info("Legacy configuration successfully migrated.");
      } catch (err) {
        logger.error("Failed to migrate legacy config.json:", err);
      }
    }
  }

  getUserConfig(): Readonly<UserConfig> {
    return this.userConfig;
  }

  getBotConfig(): Readonly<BotConfig> {
    return this.botConfig;
  }

  getEnvConfig(): Readonly<EnvConfig> {
    return this.envConfig;
  }

  isSimulationMode(): boolean {
    return this.simulationMode;
  }

  setSimulationMode(enabled: boolean): void {
    this.simulationMode = enabled;
  }

  async updateUserConfig(updater: (draft: UserConfig) => void | UserConfig): Promise<void> {
    return this.enqueueWrite(async () => {
      if (this.database) {
        this.userConfig = this.database.update("user_config", UserConfigSchema, updater);
        return;
      }
      const cloned: UserConfig = JSON.parse(JSON.stringify(this.userConfig));
      const result = updater(cloned);
      const updated = result !== undefined ? result : cloned;

      const validated = UserConfigSchema.parse(updated);
      if (!this.simulationMode) {
        await this.userStorage.save(validated);
      }
      this.userConfig = validated;
    });
  }

  async updateBotConfig(updater: (draft: BotConfig) => void | BotConfig): Promise<void> {
    return this.enqueueWrite(async () => {
      if (this.database) {
        this.botConfig = this.database.update("bot_config", BotConfigSchema, updater);
        return;
      }
      const cloned: BotConfig = JSON.parse(JSON.stringify(this.botConfig));
      const result = updater(cloned);
      const updated = result !== undefined ? result : cloned;

      const validated = BotConfigSchema.parse(updated);
      if (!this.simulationMode) {
        await this.botStorage.save(validated);
      }
      this.botConfig = validated;
    });
  }

  private enqueueWrite<T>(action: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      this.writeQueue = this.writeQueue.then(async () => {
        try {
          const res = await action();
          resolve(res);
        } catch (err) {
          reject(err);
        }
      });
    });
  }

  async getWorldFolder(): Promise<string> {
    const props = await this.readServerProperties();
    return props.get("level-name") || "world";
  }

  async isOnlineMode(): Promise<boolean> {
    const props = await this.readServerProperties();
    return (props.get("online-mode") || "false").toLowerCase() === "true";
  }

  async isWhitelistEnabled(): Promise<boolean> {
    const props = await this.readServerProperties();
    return (props.get("white-list") || "false").toLowerCase() === "true";
  }

  private async readServerProperties(): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    const serverDir = path.isAbsolute(this.botConfig.server_directory)
      ? this.botConfig.server_directory
      : path.join(this.projectRoot, this.botConfig.server_directory);

    const propsFile = path.join(serverDir, "server.properties");
    try {
      const content = await fs.readFile(propsFile, "utf-8");
      for (const line of content.split("\n")) {
        const trimmed = line.trim();
        if (trimmed && !trimmed.startsWith("#") && trimmed.includes("=")) {
          const [key, ...rest] = trimmed.split("=");
          if (key) {
            map.set(key.trim(), rest.join("=").trim());
          }
        }
      }
    } catch {
      // Properties file not present or unreadable, defaults apply
    }
    return map;
  }

  resolveRolePermissions(
    roles: Array<{ id: string; name: string }>,
    defaultRoleId: string
  ): Record<string, string[]> {
    const resolved: Record<string, string[]> = {};
    const permissions = this.userConfig.permissions;

    for (const [roleName, cmds] of Object.entries(permissions)) {
      if (roleName === "@everyone") {
        resolved[defaultRoleId] = cmds;
        continue;
      }

      const match = roles.find((r) => r.name.toLowerCase() === roleName.toLowerCase());
      if (match) {
        resolved[match.id] = cmds;
      }
    }

    return resolved;
  }
}
