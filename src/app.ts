import { AppLifecycle, AppState } from "./core/types";
import { logger } from "./core/logger";

export class Application implements AppLifecycle {
  private state: AppState = "stopped";
  private shutdownHooks: Array<() => Promise<void>> = [];

  constructor() {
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

    // Lifecycle startup logic will hook in here in future phases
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

    this.state = "stopped";
    logger.info("MC-Bot Application stopped cleanly.");
  }

  getState(): AppState {
    return this.state;
  }
}

export const app = new Application();
