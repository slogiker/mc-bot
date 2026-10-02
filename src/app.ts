import path from "path";
import { AppLifecycle, AppState } from "./core/types";
import { logger } from "./core/logger";
import { ConfigService } from "./config/config.service";
import { IServerManager } from "./minecraft/server-interface";
import { MockServerManager } from "./minecraft/mock-server.manager";
import { TmuxServerManager } from "./minecraft/tmux-server.manager";
import { LogDispatcher } from "./minecraft/log-dispatcher";
import { RconService } from "./minecraft/rcon.service";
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
  public rconService!: RconService;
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
    this.configService = new ConfigService(projectRoot);
    await this.configService.init();
    if (isSimulate) {
      this.configService.setSimulationMode(true);
      logger.info("👻 GHOST MODE ACTIVE: No files will be modified. Server is mocked.");
    }

    // 2. Log Dispatcher & RCON
    const logFilePath = path.join(
      projectRoot,
      this.configService.getBotConfig().server_directory,
      "logs",
      "latest.log"
    );
    this.logDispatcher = new LogDispatcher(logFilePath);

    const env = this.configService.getEnvConfig();
    this.rconService = new RconService(
      env.rconHost,
      env.rconPort,
      () => this.configService.getEnvConfig().rconPassword || "mc-bot-rcon"
    );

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
    this.minecraftService = new MinecraftService(
      this.serverManager,
      this.rconService,
      this.logDispatcher,
      this.configService
    );

    // 5. World Backup Engine & Scheduler
    this.backupService = new BackupService(this.configService, projectRoot);
    await this.backupService.init();

    this.scheduler = new TaskScheduler(
      this.backupService,
      this.minecraftService,
      this.configService
    );
    this.scheduler.start();
    this.registerShutdownHook(async () => this.scheduler.stop());

    // 6. Security (Linking & JoinGuard)
    const linksPath = path.join(projectRoot, "data", "mc_links.json");
    this.linkService = new LinkService(linksPath);
    this.joinGuardService = new JoinGuardService(
      this.linkService,
      this.rconService,
      this.configService
    );

    // 7. External Integrations
    this.mojangService = new MojangService();
    this.modrinthService = new ModrinthService();
    this.playitService = new PlayitService("https://api.playit.gg", async () => {
      return this.configService.getEnvConfig().playitSecretKey || null;
    });
    this.installerService = new InstallerService(this.configService, projectRoot);
    this.versionService = new VersionService();

    // 8. Player Telemetry & Datapack Services
    this.playerStatsService = new PlayerStatsService(
      this.configService,
      this.rconService,
      this.mojangService,
      this.linkService,
      projectRoot
    );

    this.datapackService = new DatapackService(this.configService, projectRoot);
    await this.datapackService.ensureDatapackInstalled();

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
          playitService: this.playitService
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
      this.joinGuardService.dispose();
      await this.minecraftService.stop();
    });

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
