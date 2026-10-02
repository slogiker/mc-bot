import { execFile } from "child_process";
import util from "util";
import fs from "fs/promises";
import path from "path";
import { IServerManager, ServerOperationResult } from "./server-interface";
import { ServerStateManager } from "./state";
import { LogDispatcher } from "./log-dispatcher";
import { IConfigService } from "../config/types";
import { logger } from "../core/logger";

const execFileAsync = util.promisify(execFile);

export class TmuxServerManager implements IServerManager {
  private readonly sessionName = "minecraft";
  private readonly stateManager: ServerStateManager;
  private cachedIsRunning = false;
  private lastStatusCheck = 0;
  private readonly statusCacheTtlMs = 5000;
  private startTime: number | null = null;
  private intentionalStop = true;

  constructor(
    private readonly configService: IConfigService,
    private readonly logDispatcher?: LogDispatcher,
    private readonly projectRoot: string = process.cwd()
  ) {
    const serverDir = this.getServerDir();
    this.stateManager = new ServerStateManager(path.join(serverDir, "bot_state.json"));
  }

  private getServerDir(): string {
    const rawDir = this.configService.getBotConfig().server_directory;
    return path.isAbsolute(rawDir) ? rawDir : path.join(this.projectRoot, rawDir);
  }

  private async runTmux(args: string[]): Promise<{ stdout: string; stderr: string; success: boolean }> {
    try {
      const { stdout, stderr } = await execFileAsync("tmux", args, { timeout: 5000 });
      return { stdout, stderr, success: true };
    } catch (err: any) {
      return {
        stdout: err.stdout || "",
        stderr: err.stderr || err.message || "",
        success: false,
      };
    }
  }

  async isRunning(): Promise<boolean> {
    const now = Date.now();
    if (now - this.lastStatusCheck < this.statusCacheTtlMs) {
      return this.cachedIsRunning;
    }

    const res = await this.runTmux(["has-session", "-t", this.sessionName]);
    this.cachedIsRunning = res.success;
    this.lastStatusCheck = now;
    return this.cachedIsRunning;
  }

  async isIntentionallyStopped(): Promise<boolean> {
    const state = await this.stateManager.load();
    this.intentionalStop = state.intentional_stop;
    this.startTime = state.start_time;
    return this.intentionalStop;
  }

  getStartTime(): number | null {
    return this.startTime;
  }

  async start(): Promise<ServerOperationResult> {
    if (await this.isRunning()) {
      logger.info("TmuxServerManager: Server is already running.");
      return { success: false, message: "Server is already running" };
    }

    const serverDir = this.getServerDir();
    const jarPath = path.join(serverDir, "server.jar");

    const jarExists = await fs
      .access(jarPath)
      .then(() => true)
      .catch(() => false);
    if (!jarExists) {
      const msg = `Server jar not found at ${jarPath}`;
      logger.error(msg);
      return { success: false, message: msg };
    }

    // Kill any dead/stale session with the same name
    await this.runTmux(["kill-session", "-t", this.sessionName]);

    const userCfg = this.configService.getUserConfig();
    const javaPath = process.env.JAVA_PATH || "java";
    const javaCmd = `cd "${serverDir}" && "${javaPath}" -Xms${userCfg.java_ram_min} -Xmx${userCfg.java_ram_max} -jar "server.jar" nogui`;

    logger.info(`TmuxServerManager: Starting server with command: ${javaCmd}`);
    const launchRes = await this.runTmux([
      "new-session",
      "-d",
      "-s",
      this.sessionName,
      "bash",
      "-c",
      javaCmd,
    ]);

    if (!launchRes.success) {
      const msg = `Failed to start tmux session: ${launchRes.stderr}`;
      logger.error(msg);
      return { success: false, message: msg };
    }

    this.intentionalStop = false;
    this.startTime = Date.now() / 1000;
    await this.stateManager.save({
      intentional_stop: false,
      start_time: this.startTime,
    });

    // Invalidate cached status
    this.lastStatusCheck = 0;

    // Check if the process dies immediately
    await new Promise((resolve) => setTimeout(resolve, 3000));
    if (!(await this.isRunning())) {
      logger.error("TmuxServerManager: Process terminated immediately after launching.");
      return {
        success: false,
        message: "Server crashed immediately after start. Check logs/latest.log for details.",
      };
    }

    logger.info("TmuxServerManager: Server started successfully.");
    return { success: true, message: "Server started successfully" };
  }

  async stop(): Promise<ServerOperationResult> {
    if (!(await this.isRunning())) {
      logger.info("TmuxServerManager: Server is not running.");
      return { success: false, message: "Server is not running" };
    }

    this.intentionalStop = true;
    this.startTime = null;
    await this.stateManager.save({
      intentional_stop: true,
      start_time: null,
    });

    logger.info("TmuxServerManager: Sending stop command via tmux...");
    await this.sendCommand("stop");

    if (this.logDispatcher) {
      logger.info("TmuxServerManager: Waiting for server shutdown confirmation via logs...");
      const stoppedGracefully = await this.logDispatcher.waitForPattern(
        "Thread RCON Listener stopped",
        45000
      );
      if (!stoppedGracefully) {
        logger.warn("TmuxServerManager: Server did not stop gracefully within 45s. Emergency killing session.");
        return this.emergencyStop();
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 2000));
    if (await this.isRunning()) {
      return this.emergencyStop();
    }

    this.lastStatusCheck = 0;
    logger.info("TmuxServerManager: Server stopped successfully.");
    return { success: true, message: "Server stopped successfully" };
  }

  async emergencyStop(): Promise<ServerOperationResult> {
    logger.warn("TmuxServerManager: Emergency stopping tmux session...");
    this.intentionalStop = true;
    this.startTime = null;
    await this.stateManager.save({
      intentional_stop: true,
      start_time: null,
    });

    const res = await this.runTmux(["kill-session", "-t", this.sessionName]);
    this.lastStatusCheck = 0;

    if (res.success) {
      return { success: true, message: "Server forcefully stopped" };
    } else {
      return { success: false, message: `Failed to kill tmux session: ${res.stderr}` };
    }
  }

  async restart(): Promise<ServerOperationResult> {
    logger.info("TmuxServerManager: Restarting server...");
    const stopRes = await this.stop();
    if (!stopRes.success) {
      return { success: false, message: `Failed to stop server: ${stopRes.message}` };
    }

    await new Promise((resolve) => setTimeout(resolve, 3000));
    return this.start();
  }

  async sendCommand(command: string): Promise<void> {
    const res = await this.runTmux(["send-keys", "-t", this.sessionName, "--", command, "C-m"]);
    if (res.success) {
      logger.info(`TmuxServerManager: Sent command to server: ${command}`);
    } else {
      logger.error(`TmuxServerManager: Failed to send command '${command}': ${res.stderr}`);
    }
  }
}
