import { EventEmitter } from "events";
import { IServerManager, ServerOperationResult } from "./server-interface";
import { IRconService, RconResult } from "./rcon.service";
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
  private operation: string | null = null;

  constructor(
    private readonly serverManager: IServerManager,
    private readonly rconService: IRconService,
    private readonly logDispatcher: LogDispatcher,
    private readonly configService: IConfigService,
    private readonly beforeLaunch?: () => Promise<void>
  ) {
    super();
  }

  async start(isAutoRestart = false): Promise<ServerOperationResult> {
    return this.runOperation("start", async () => {
      await this.beforeLaunch?.();
      const res = await this.serverManager.start();
      if (res.success) {
        if (!isAutoRestart) {
          this.restartAttempts = 0;
        }
        await this.logDispatcher.start();
        this.emit("server:started");
      }
      return res;
    });
  }

  async stop(): Promise<ServerOperationResult> {
    return this.runOperation("stop", async () => {
      await this.rconService.disconnect();
      const res = await this.serverManager.stop();
      if (res.success) {
        this.restartAttempts = 0;
        await this.logDispatcher.stop();
        this.emit("server:stopped");
      }
      return res;
    });
  }

  async isRunning(): Promise<boolean> {
    return this.serverManager.isRunning();
  }

  async emergencyStop(): Promise<ServerOperationResult> {
    return this.runOperation("emergencyStop", async () => {
      await this.rconService.disconnect();
      const res = await this.serverManager.emergencyStop();
      await this.logDispatcher.stop();
      this.restartAttempts = 0;
      this.emit("server:emergency-stopped");
      return res;
    });
  }

  async kill(): Promise<ServerOperationResult> {
    return this.emergencyStop();
  }

  async restart(): Promise<ServerOperationResult> {
    return this.runOperation("restart", async () => {
      await this.beforeLaunch?.();
      await this.rconService.disconnect();
      const res = await this.serverManager.restart();
      if (res.success) {
        this.restartAttempts = 0;
        await this.logDispatcher.start();
        this.emit("server:restarted");
      }
      return res;
    });
  }

  private async runOperation(name: string, operation: () => Promise<ServerOperationResult>): Promise<ServerOperationResult> {
    if (this.operation) {
      return { success: false, message: `Minecraft is already handling a ${this.operation} operation.` };
    }
    this.operation = name;
    try {
      return await operation();
    } finally {
      this.operation = null;
    }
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
    try {
      await this.serverManager.sendCommand(command);
      return { success: true, response: "Command dispatched to server console." };
    } catch (error) {
      return { success: false, response: error instanceof Error ? error.message : String(error) };
    }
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
      await this.checkCrashState().catch((error) => logger.error("Minecraft crash check failed:", error));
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

    if (!this.operation && !isRunning && !isIntentionallyStopped) {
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
