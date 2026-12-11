import fs from "node:fs/promises";
import { BotDatabase } from "./storage/bot-database";
import { ChunkMapService } from "./minecraft/chunk-map.service";
import { ModerationService } from "./minecraft/moderation.service";
import path from "path";
import { AppLifecycle, AppState } from "./core/types";
import { logger } from "./core/logger";
import { ConfigService } from "./config/config.service";
import { IServerManager } from "./minecraft/server-interface";
import { MockServerManager } from "./minecraft/mock-server.manager";
import { TmuxServerManager } from "./minecraft/tmux-server.manager";
import { LogDispatcher } from "./minecraft/log-dispatcher";
import { IRconService, RconService } from "./minecraft/rcon.service";
import { MinecraftService } from "./minecraft/minecraft.service";
import { BackupService } from "./backups/backup.service";
import { TaskScheduler } from "./backups/scheduler";
import { LinkService } from "./security/link.service";
import { JoinGuardService } from "./security/join-guard.service";
import { MojangService } from "./integrations/mojang.service";
import { ModrinthService } from "./integrations/modrinth.service";
import { PlayitService } from "./integrations/playit.service";
import { InstallerService } from "./integrations/installer.service";
import { VersionService } from "./integrations/version.service";
import { SoftwareService } from "./integrations/software.service";
import { RestoreService } from "./backups/restore.service";
import { DiscordBot } from "./discord/client";
import { PlayerStatsService } from "./minecraft/stats.service";
import { DatapackService } from "./minecraft/datapack.service";
import { AdminApiServer } from "./api/server";

export interface ApplicationOptions {
  simulationMode?: boolean;
  projectRoot?: string;
  skipDiscord?: boolean;
  enableAdminApi?: boolean;
  adminApiPort?: number;
}

export class Application implements AppLifecycle {
  private state: AppState = "stopped";
  private shutdownHooks: Array<() => Promise<void>> = [];

  public configService!: ConfigService;
  public serverManager!: IServerManager;
  public logDispatcher!: LogDispatcher;
  public rconService!: IRconService;
  public minecraftService!: MinecraftService;
  public backupService!: BackupService;
  public scheduler!: TaskScheduler;
  public linkService!: LinkService;
  public joinGuardService!: JoinGuardService;
  public mojangService!: MojangService;
  public modrinthService!: ModrinthService;
  public playitService!: PlayitService;
  public installerService!: InstallerService;
  public versionService!: VersionService;
  public softwareService!: SoftwareService;
  public restoreService!: RestoreService;
  public playerStatsService!: PlayerStatsService;
  public datapackService!: DatapackService;
  public adminApi?: AdminApiServer;
  public discordBot?: DiscordBot;

  constructor(private readonly options: ApplicationOptions = {}) {
    this.state = "stopped";
  }

  registerShutdownHook(hook: () => Promise<void>): void {
    this.shutdownHooks.push(hook);
  }

  async start(): Promise<void> {
    if (this.state !== "stopped") {
      logger.warn(`Application already in state: ${this.state}`);
      return;
    }

    this.state = "starting";
    logger.info("Initializing MC-Bot Node.js Application (v4.0.0)...");

    const projectRoot = this.options.projectRoot || process.cwd();
    const isSimulate =
      this.options.simulationMode ??
      (process.argv.includes("--simulate") || process.env.SIMULATE === "true");

    // 1. Config Service
    const database = new BotDatabase(projectRoot, isSimulate);
    this.registerShutdownHook(async () => database.close());
    this.configService = new ConfigService(projectRoot, database);
    await this.configService.init(isSimulate);
    if (isSimulate) {
      logger.info("👻 GHOST MODE ACTIVE: No files will be modified. Server is mocked.");
    }

    // 2. Log Dispatcher & RCON
    const serverDirectory = () => path.resolve(projectRoot, this.configService.getBotConfig().server_directory);
    const logFilePath = path.join(serverDirectory(), "logs", "latest.log");
    this.logDispatcher = new LogDispatcher(logFilePath);

    const env = this.configService.getEnvConfig();
    if (isSimulate) {
      const execute = async (_command: string) => ({ success: true, response: "Simulated RCON" });
      this.rconService = { execute, sendCommand: execute, isConnected: async () => true, disconnect: async () => {} };
    } else {
      this.rconService = new RconService(
        env.rconHost, env.rconPort,
        () => this.configService.getEnvConfig().rconPassword || "mc-bot-rcon"
      );
    }


    // 3. Server Manager
    if (isSimulate) {
      this.serverManager = new MockServerManager();
    } else {
      this.serverManager = new TmuxServerManager(
        this.configService,
        this.logDispatcher,
        projectRoot
      );
    }

    // 4. Minecraft Service Facade
    this.datapackService = new DatapackService(this.configService, projectRoot);
    this.minecraftService = new MinecraftService(
      this.serverManager,
      this.rconService,
      this.logDispatcher,
      this.configService,
      async () => { await this.datapackService.ensureDatapackInstalled(); }
    );

    // 5. World Backup Engine & Scheduler
    this.backupService = new BackupService(this.configService, projectRoot, async () => {
      if (isSimulate || !(await this.minecraftService.isRunning())) return;
      const send = async (command: string) => {
        const response = await this.rconService.sendCommand(command);
        if (!response.success) throw new Error(`Minecraft rejected ${command}: ${response.response}`);
        return response.response;
      };
      const saveOff = await send("save-off");
      const wasAlreadyOff = /already/i.test(saveOff);
      const resume = async () => { if (!wasAlreadyOff) await send("save-on"); };
      try {
        const saved = await send("save-all flush");
        if (!/\bsaved\b/i.test(saved)) throw new Error("Minecraft did not confirm the world was saved.");
        return resume;
      } catch (error) {
        await resume();
        throw error;
      }
    });
    const destination = process.env.BACKUP_RSYNC_DEST?.match(/^([a-zA-Z0-9._-]+)@([a-zA-Z0-9._-]+):(\/[a-zA-Z0-9/._-]*)$/);
    if (!isSimulate && destination) {
      this.backupService.setNasConfig({
        user: destination[1]!, host: destination[2]!, destDir: destination[3]!,
        sshKeyPath: process.env.BACKUP_SSH_KEY || "~/.ssh/mc-bot-backup"
      });
    }
    await this.backupService.init();

    this.scheduler = new TaskScheduler(
      this.backupService,
      this.minecraftService,
      this.configService
    );
    if (!isSimulate) this.scheduler.start();
    this.registerShutdownHook(async () => this.scheduler.stop());

    // 6. Security (Linking & JoinGuard)
    this.linkService = new LinkService(undefined, database);
    this.joinGuardService = new JoinGuardService(
      this.linkService,
      this.rconService,
      this.configService
    );

    // 7. External Integrations
    this.mojangService = new MojangService();
    this.modrinthService = new ModrinthService();
    this.playitService = new PlayitService("https://api.playit.gg", async () => {
      const playit = this.configService.getEnvConfig();
      if (isSimulate || !playit.enablePlayit) return null;
      if (playit.playitSecretKey) return playit.playitSecretKey;
      return fs.readFile(path.join(projectRoot, "data", "playit_secret.key"), "utf8")
        .then((key) => key.trim() || null)
        .catch(() => null);
    });
    this.installerService = new InstallerService(this.configService, projectRoot);
    this.versionService = new VersionService();
    this.softwareService = new SoftwareService({
      getLatestVersion: async (platform) => (await this.versionService.getVersions(platform, 1))[0] ?? null
    });
    this.restoreService = new RestoreService();

    const moderation = isSimulate ? undefined : new ModerationService(this.rconService, path.join(projectRoot, "data", "moderation.jsonl"), {
      canModerate: (actor) => actor === "dashboard:operator" || /^discord:[0-9]+$/.test(actor),
      isOwner: (actor) => actor === "dashboard:operator"
    });

    // 8. Player Telemetry & Datapack Services
    this.playerStatsService = new PlayerStatsService(
      this.configService,
      this.rconService,
      this.mojangService,
      this.linkService,
      projectRoot
    );


    // 9. Admin REST API Server (Web Dashboard Foundation)
    const shouldStartApi =
      this.options.enableAdminApi ??
      (process.env.ENABLE_ADMIN_API === "true" || Boolean(process.env.ADMIN_API_KEY));

    if (shouldStartApi) {
      this.adminApi = new AdminApiServer(
        {
          minecraftService: this.minecraftService,
          configService: this.configService,
          backupService: this.backupService,
          linkService: this.linkService,
          playerStatsService: this.playerStatsService,
          rconService: this.rconService,
          playitService: this.playitService,
          versionService: this.versionService,
          modrinthService: this.modrinthService,
          softwareService: this.softwareService,
          restoreService: this.restoreService,
          moderation,
          serverDirectory,
          chunkMapService: new ChunkMapService(this.configService, projectRoot)
        },
        {
          port: this.options.adminApiPort
        }
      );
      await this.adminApi.start();
      this.registerShutdownHook(async () => {
        if (this.adminApi) {
          await this.adminApi.stop();
        }
      });
    }

    // 10. Discord Presentation Layer
    const botToken = env.botToken || process.env.DISCORD_TOKEN;
    if (!this.options.skipDiscord && botToken) {
      this.discordBot = new DiscordBot({
        configService: this.configService,
        minecraftService: this.minecraftService,
        rconService: this.rconService,
        backupService: this.backupService,
        linkService: this.linkService,
        joinGuardService: this.joinGuardService,
        mojangService: this.mojangService,
        modrinthService: this.modrinthService,
        playitService: this.playitService,
        installerService: this.installerService,
        versionService: this.versionService,
        softwareService: this.softwareService,
        logDispatcher: this.logDispatcher,
        moderation,
        serverDirectory,
        playerStatsService: this.playerStatsService
      });

      this.registerShutdownHook(async () => {
        if (this.discordBot) {
          await this.discordBot.stop();
        }
      });

      await this.discordBot.start(botToken);
    }

    this.registerShutdownHook(async () => {
      this.minecraftService.stopCrashMonitor();
      this.joinGuardService.dispose();
      await this.minecraftService.stop();
    });

    if (!isSimulate && this.configService.getBotConfig().update_restart_pending) {
      const result = await this.minecraftService.start();
      if (result.success) {
        await this.configService.updateBotConfig((draft) => {
          delete draft.update_restart_pending;
        });
      } else {
        logger.error(`Minecraft could not resume after maintenance: ${result.message}`);
      }
    }

    if (!isSimulate) this.minecraftService.startCrashMonitor();
    this.state = "running";
    logger.info("MC-Bot Application started successfully.");
  }

  async stop(): Promise<void> {
    if (this.state === "stopped" || this.state === "stopping") {
      return;
    }

    this.state = "stopping";
    logger.info("Shutting down MC-Bot Application...");

    for (const hook of this.shutdownHooks.reverse()) {
      try {
        await hook();
      } catch (err) {
        logger.error("Error executing shutdown hook:", err);
      }
    }
    this.shutdownHooks = [];

    this.state = "stopped";
    logger.info("MC-Bot Application stopped cleanly.");
  }

  getState(): AppState {
    return this.state;
  }
}

export const app = new Application();
