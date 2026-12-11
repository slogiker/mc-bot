import { execFile } from "child_process";
import util from "util";
import fs from "fs/promises";
import path from "path";
import { IServerManager, ServerOperationResult } from "./server-interface";
import { ServerStateManager } from "./state";
import { LogDispatcher } from "./log-dispatcher";
import { IConfigService } from "../config/types";
import { JreService } from "../integrations/jre.service";
import { resolveInstalledLoader } from "../integrations/forge-loader.service";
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
    _logDispatcher?: LogDispatcher,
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
    const botConfig = this.configService.getBotConfig();
    const platform = botConfig.installed_platform;
    let argfile: string | undefined;
    if (platform === "forge" || platform === "neoforge") {
      try { argfile = (await resolveInstalledLoader(serverDir, platform, botConfig.installed_version ?? ""))?.argfile; }
      catch { return { success: false, message: "Installed loader metadata is invalid or does not match configuration." }; }
      if (!argfile) return { success: false, message: "Installed loader metadata is missing." };
    }
    const jarPath = path.join(serverDir, argfile ?? "server.jar");

    const jarExists = await fs
      .access(jarPath)
      .then(() => true)
      .catch(() => false);
    if (!jarExists) {
      const msg = `Server launch file not found at ${jarPath}`;
      logger.error(msg);
      return { success: false, message: msg };
    }

    // Kill any dead/stale session with the same name
    await this.runTmux(["kill-session", "-t", this.sessionName]);

    const userCfg = this.configService.getUserConfig();
    let javaPath: string;
    try { javaPath = await new JreService(this.projectRoot).getJavaExecutable(botConfig.installed_version); }
    catch (error) { return { success: false, message: error instanceof Error ? error.message : "Java could not be resolved." }; }
    const launchRes = await this.runTmux([
      "new-session", "-d", "-s", this.sessionName, "-c", serverDir, "--",
      javaPath, `-Xms${userCfg.java_ram_min}`, `-Xmx${userCfg.java_ram_max}`,
      ...(argfile ? ["@" + argfile, "nogui"] : ["-jar", "server.jar", "nogui"])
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
    try {
      await this.sendCommand("stop");
    } catch (error) {
      return { success: false, message: error instanceof Error ? error.message : String(error) };
    }

    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      this.lastStatusCheck = 0;
      if (!(await this.isRunning())) {
        logger.info("TmuxServerManager: Server stopped successfully.");
        return { success: true, message: "Server stopped successfully" };
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    return { success: false, message: "Minecraft is still shutting down. Check its console before trying again." };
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
      throw new Error(`Could not send command to the Minecraft console: ${res.stderr}`);
    }
  }
}
