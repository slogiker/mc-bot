import { EventEmitter } from "events";
import { IServerManager, ServerOperationResult } from "./server-interface";
import { RconService, RconResult } from "./rcon.service";
import { LogDispatcher } from "./log-dispatcher";
import { IConfigService } from "../config/types";
import { logger } from "../core/logger";

export interface MinecraftServerStatus {
  isRunning: boolean;
  isIntentionallyStopped: boolean;
  uptimeSeconds: number | null;
  rconOnline: boolean;
  restartAttempts: number;
}

export class MinecraftService extends EventEmitter {
  private crashCheckInterval: NodeJS.Timeout | null = null;
  private restartAttempts = 0;

  constructor(
    private readonly serverManager: IServerManager,
    private readonly rconService: RconService,
    private readonly logDispatcher: LogDispatcher,
    private readonly configService: IConfigService
  ) {
    super();
  }

  async start(isAutoRestart = false): Promise<ServerOperationResult> {
    const res = await this.serverManager.start();
    if (res.success) {
      if (!isAutoRestart) {
        this.restartAttempts = 0;
      }
      await this.logDispatcher.start();
      this.emit("server:started");
    }
    return res;
  }

  async stop(): Promise<ServerOperationResult> {
    await this.rconService.disconnect();
    const res = await this.serverManager.stop();
    if (res.success) {
      this.restartAttempts = 0;
      await this.logDispatcher.stop();
      this.emit("server:stopped");
    }
    return res;
  }

  async isRunning(): Promise<boolean> {
    return this.serverManager.isRunning();
  }

  async emergencyStop(): Promise<ServerOperationResult> {
    await this.rconService.disconnect();
    const res = await this.serverManager.emergencyStop();
    await this.logDispatcher.stop();
    this.restartAttempts = 0;
    this.emit("server:emergency-stopped");
    return res;
  }

  async kill(): Promise<ServerOperationResult> {
    return this.emergencyStop();
  }

  async restart(): Promise<ServerOperationResult> {
    await this.rconService.disconnect();
    const res = await this.serverManager.restart();
    if (res.success) {
      this.restartAttempts = 0;
      await this.logDispatcher.start();
      this.emit("server:restarted");
    }
    return res;
  }

  async sendCommand(command: string): Promise<RconResult> {
    const isRunning = await this.serverManager.isRunning();
    if (!isRunning) {
      return { success: false, response: "Server is offline." };
    }

    // Prefer RCON execution if available
    try {
      const rconRes = await this.rconService.execute(command);
      if (rconRes.success) {
        return rconRes;
      }
    } catch {
      // fallback to server manager console
    }

    // Fallback to console input (send-keys)
    await this.serverManager.sendCommand(command);
    return { success: true, response: "Command dispatched to server console." };
  }

  async getStatus(): Promise<MinecraftServerStatus> {
    const isRunning = await this.serverManager.isRunning();
    const isIntentionallyStopped = await this.serverManager.isIntentionallyStopped();
    const startTime = this.serverManager.getStartTime();

    let uptimeSeconds: number | null = null;
    if (isRunning && startTime) {
      uptimeSeconds = Math.max(0, Math.floor(Date.now() / 1000 - startTime));
    }

    let rconOnline = false;
    if (isRunning) {
      rconOnline = await this.rconService.isConnected();
    }

    return {
      isRunning,
      isIntentionallyStopped,
      uptimeSeconds,
      rconOnline,
      restartAttempts: this.restartAttempts,
    };
  }

  startCrashMonitor(intervalMs = 30000): void {
    if (this.crashCheckInterval) {
      return;
    }

    logger.info(`MinecraftService: Starting crash monitor (${intervalMs / 1000}s check interval)...`);
    this.crashCheckInterval = setInterval(async () => {
      await this.checkCrashState();
    }, intervalMs);
  }

  stopCrashMonitor(): void {
    if (this.crashCheckInterval) {
      clearInterval(this.crashCheckInterval);
      this.crashCheckInterval = null;
      logger.info("MinecraftService: Stopped crash monitor.");
    }
  }

  async checkCrashState(): Promise<void> {
    const isRunning = await this.serverManager.isRunning();
    const isIntentionallyStopped = await this.serverManager.isIntentionallyStopped();

    if (!isRunning && !isIntentionallyStopped) {
      logger.warn("MinecraftService: Server process died unexpectedly! Crash detected.");
      const maxRetries = this.configService.getUserConfig().max_auto_restarts;

      if (this.restartAttempts < maxRetries) {
        this.restartAttempts++;
        logger.info(
          `MinecraftService: Auto-restarting server (Attempt ${this.restartAttempts}/${maxRetries})...`
        );
        this.emit("server:crash-detected", { attempt: this.restartAttempts, maxRetries });
        await this.start(true);
      } else {
        logger.error(
          `MinecraftService: Max auto-restart attempts (${maxRetries}) reached. Giving up until manual start.`
        );
        this.emit("server:crash-limit-reached", { attempts: this.restartAttempts });
      }
    }
  }
}
