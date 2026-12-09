import { IServerManager, ServerOperationResult } from "./server-interface";
import { logger } from "../core/logger";

export class MockServerManager implements IServerManager {
  private running = false;
  private intentionalStop = true;
  private startTime: number | null = null;
  public lastSentCommand: string | null = null;
  public startupFailureMessage: string | null = null;

  async isRunning(): Promise<boolean> {
    return this.running;
  }

  async isIntentionallyStopped(): Promise<boolean> {
    return this.intentionalStop;
  }

  getStartTime(): number | null {
    return this.startTime;
  }

  async start(): Promise<ServerOperationResult> {
    if (this.running) {
      logger.info("MockServer: Server is already running.");
      return { success: false, message: "Server is already running" };
    }

    if (this.startupFailureMessage) {
      logger.error(`MockServer: Simulated failure: ${this.startupFailureMessage}`);
      return { success: false, message: this.startupFailureMessage };
    }

    logger.info("Ghost Mode: Starting simulated Minecraft server...");
    await new Promise((resolve) => setTimeout(resolve, 50));

    this.running = true;
    this.intentionalStop = false;
    this.startTime = Date.now() / 1000;

    logger.info("Ghost Mode: Server started successfully (Simulation).");
    return { success: true, message: "Server started successfully (Simulation)" };
  }

  async stop(): Promise<ServerOperationResult> {
    if (!this.running) {
      logger.info("MockServer: Server is not running.");
      return { success: false, message: "Server is not running" };
    }

    logger.info("Ghost Mode: Stopping simulated Minecraft server...");
    await new Promise((resolve) => setTimeout(resolve, 50));

    this.running = false;
    this.intentionalStop = true;
    this.startTime = null;

    logger.info("Ghost Mode: Server stopped successfully (Simulation).");
    return { success: true, message: "Server stopped successfully (Simulation)" };
  }

  async emergencyStop(): Promise<ServerOperationResult> {
    logger.info("Ghost Mode: Forcefully stopping simulated Minecraft server...");
    this.running = false;
    this.intentionalStop = true;
    this.startTime = null;
    return { success: true, message: "Server forcefully stopped (Simulation)" };
  }

  async restart(): Promise<ServerOperationResult> {
    logger.info("Ghost Mode: Restarting simulated Minecraft server...");
    await this.stop();
    await new Promise((resolve) => setTimeout(resolve, 50));
    return this.start();
  }

  async sendCommand(command: string): Promise<void> {
    this.lastSentCommand = command;
    if (!this.running) {
      logger.warn(`Ghost Mode: Cannot send command '${command}', server is offline.`);
      return;
    }
    logger.info(`Ghost Mode: Sent command: '${command}'`);
  }

  // Helper for test assertions: simulate unexpected crash
  simulateCrash(): void {
    this.running = false;
    this.intentionalStop = false;
    this.startTime = null;
  }
}
