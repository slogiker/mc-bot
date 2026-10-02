import { EventEmitter } from "events";
import { ChildProcess, spawn } from "child_process";
import readline from "readline";
import fs from "fs/promises";
import { logger } from "../core/logger";

export class LogDispatcher extends EventEmitter {
  private buffer: string[] = [];
  private readonly maxBufferSize = 200;
  private tailProcess: ChildProcess | null = null;
  private running = false;
  private rl: readline.Interface | null = null;

  constructor(private readonly logFilePath: string) {
    super();
    this.setMaxListeners(50);
  }

  getRecentLogs(count = 50): string[] {
    return this.buffer.slice(-count);
  }

  pushLine(line: string): void {
    const trimmed = line.trim();
    if (!trimmed) return;

    this.buffer.push(trimmed);
    if (this.buffer.length > this.maxBufferSize) {
      this.buffer.shift();
    }

    this.emit("line", trimmed);
  }

  async waitForPattern(pattern: string, timeoutMs = 60000): Promise<boolean> {
    // 1. Check recent buffer in reverse order first (matches Python behavior)
    for (let i = this.buffer.length - 1; i >= 0; i--) {
      const line = this.buffer[i];
      if (line && line.includes(pattern)) {
        return true;
      }
    }

    // 2. Wait for live lines
    return new Promise<boolean>((resolve) => {
      let timer: NodeJS.Timeout;

      const onLine = (line: string) => {
        if (line.includes(pattern)) {
          clearTimeout(timer);
          this.removeListener("line", onLine);
          resolve(true);
        }
      };

      timer = setTimeout(() => {
        this.removeListener("line", onLine);
        resolve(false);
      }, timeoutMs);

      this.on("line", onLine);
    });
  }

  async start(): Promise<void> {
    if (this.running) {
      return;
    }

    this.running = true;
    logger.info(`LogDispatcher: Monitoring log file at ${this.logFilePath}`);

    try {
      const exists = await fs
        .access(this.logFilePath)
        .then(() => true)
        .catch(() => false);

      if (!exists) {
        logger.warn(`LogDispatcher: File ${this.logFilePath} does not exist yet. Waiting...`);
      }

      this.spawnTail();
    } catch (err) {
      logger.error("LogDispatcher: Failed to start log monitoring:", err);
    }
  }

  private spawnTail(): void {
    if (!this.running) return;

    try {
      this.tailProcess = spawn("tail", ["-F", "-n", "0", this.logFilePath], {
        stdio: ["ignore", "pipe", "ignore"],
      });

      if (this.tailProcess.stdout) {
        this.rl = readline.createInterface({
          input: this.tailProcess.stdout,
          crlfDelay: Infinity,
        });

        this.rl.on("line", (line) => {
          this.pushLine(line);
        });
      }

      this.tailProcess.on("exit", (code) => {
        if (this.running) {
          logger.warn(`LogDispatcher: tail process exited with code ${code}, restarting in 2s...`);
          setTimeout(() => this.spawnTail(), 2000);
        }
      });

      this.tailProcess.on("error", (err) => {
        logger.error("LogDispatcher: tail process error:", err);
      });
    } catch (err) {
      logger.error("LogDispatcher: Failed to spawn tail process:", err);
    }
  }

  async stop(): Promise<void> {
    this.running = false;

    if (this.rl) {
      this.rl.close();
      this.rl = null;
    }

    if (this.tailProcess) {
      try {
        this.tailProcess.kill("SIGTERM");
      } catch {
        // ignore error if already killed
      }
      this.tailProcess = null;
    }

    logger.info("LogDispatcher: Stopped.");
  }
}
