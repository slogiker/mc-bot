import { BackupService } from "./backup.service";
import { MinecraftService } from "../minecraft/minecraft.service";
import { IConfigService } from "../config/types";
import { logger } from "../core/logger";

export class TaskScheduler {
  private timer: NodeJS.Timeout | null = null;
  private lastRestartDate: string | null = null;
  private isExecuting = false;

  constructor(
    private readonly backupService: BackupService,
    private readonly minecraftService: MinecraftService,
    private readonly configService: IConfigService
  ) {}

  start(intervalMs = 60000): void {
    if (this.timer) {
      return;
    }

    logger.info("TaskScheduler: Started background scheduling loop.");
    this.timer = setInterval(() => {
      this.checkScheduledTasks().catch((err) => {
        logger.error("TaskScheduler: Unhandled error in checkScheduledTasks:", err);
      });
    }, intervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      logger.info("TaskScheduler: Stopped.");
    }
  }

  async checkScheduledTasks(now: Date = new Date()): Promise<{ ranBackup: boolean; ranRestart: boolean }> {
    if (this.isExecuting) {
      return { ranBackup: false, ranRestart: false };
    }

    this.isExecuting = true;
    let ranBackup = false;
    let ranRestart = false;

    try {
      const userCfg = this.configService.getUserConfig();
      const botCfg = this.configService.getBotConfig();

      const pad = (n: number) => String(n).padStart(2, "0");
      const currentHhMm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
      const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

      // 1. Scheduled Backup Check
      if (currentHhMm === userCfg.backup_time) {
        if (botCfg.last_auto_backup !== todayStr) {
          logger.info(`TaskScheduler: Triggering daily automated backup for ${todayStr}...`);
          await this.configService.updateBotConfig((draft) => {
            draft.last_auto_backup = todayStr;
          });

          await this.backupService.createBackup(undefined, {
            onBeforeSave: async () => {
              if (await this.minecraftService.getStatus().then((s) => s.isRunning)) {
                await this.minecraftService.sendCommand("save-off");
                await this.minecraftService.sendCommand("save-all");
              }
            },
            onAfterSave: async () => {
              if (await this.minecraftService.getStatus().then((s) => s.isRunning)) {
                await this.minecraftService.sendCommand("save-on");
              }
            },
          });

          ranBackup = true;
        }
      }

      // 2. Scheduled Restart Check
      if (currentHhMm === userCfg.restart_time) {
        if (this.lastRestartDate !== todayStr) {
          logger.info(`TaskScheduler: Triggering daily automated restart for ${todayStr}...`);
          this.lastRestartDate = todayStr;

          const status = await this.minecraftService.getStatus();
          if (status.isRunning) {
            await this.minecraftService.restart();
            ranRestart = true;
          }
        }
      }
    } finally {
      this.isExecuting = false;
    }

    return { ranBackup, ranRestart };
  }
}
