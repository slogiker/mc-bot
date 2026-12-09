import fs from "fs/promises";
import path from "path";
import { logger } from "../core/logger";

export interface BotState {
  intentional_stop: boolean;
  start_time: number | null;
}

export class ServerStateManager {
  constructor(private readonly stateFilePath: string) {}

  async load(): Promise<BotState> {
    try {
      const exists = await fs
        .access(this.stateFilePath)
        .then(() => true)
        .catch(() => false);

      if (!exists) {
        return { intentional_stop: true, start_time: null };
      }

      const content = await fs.readFile(this.stateFilePath, "utf-8");
      const parsed = JSON.parse(content);
      return {
        intentional_stop: parsed.intentional_stop ?? true,
        start_time: parsed.start_time ?? null,
      };
    } catch (err) {
      logger.error(`Failed to read state file at ${this.stateFilePath}:`, err);
      return { intentional_stop: true, start_time: null };
    }
  }

  async save(state: BotState): Promise<void> {
    try {
      const dir = path.dirname(this.stateFilePath);
      await fs.mkdir(dir, { recursive: true });

      const tempPath = `${this.stateFilePath}.tmp.${process.pid}.${Date.now()}`;
      await fs.writeFile(tempPath, JSON.stringify(state, null, 2), "utf-8");
      await fs.rename(tempPath, this.stateFilePath);
    } catch (err) {
      logger.error(`Failed to save state file at ${this.stateFilePath}:`, err);
    }
  }
}
