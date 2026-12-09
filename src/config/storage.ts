import fs from "fs/promises";
import path from "path";
import { z } from "zod";
import { logger } from "../core/logger";

export class ConfigStorage<T> {
  constructor(
    private readonly filePath: string,
    private readonly schema: z.ZodType<T, any, any>,
    private readonly defaultFactory: () => T
  ) {}

  async load(dryRun = false): Promise<T> {
    try {
      const exists = await fs
        .access(this.filePath)
        .then(() => true)
        .catch(() => false);

      if (!exists) {
        const defaults = this.defaultFactory();
        if (!dryRun) {
          await this.save(defaults);
        }
        return defaults;
      }

      const content = await fs.readFile(this.filePath, "utf-8");
      let parsed: unknown;
      try {
        parsed = JSON.parse(content);
      } catch (jsonErr) {
        logger.warn(
          `JSON parse error in ${path.basename(this.filePath)}: ${jsonErr}. Backing up and recreating.`
        );
        await this.createBackup();
        const defaults = this.defaultFactory();
        if (!dryRun) {
          await this.save(defaults);
        }
        return defaults;
      }

      const validation = this.schema.safeParse(parsed);
      if (validation.success) {
        return validation.data;
      }

      // Self-repair: attempt to merge parsed with defaults
      logger.warn(
        `Validation failed for ${path.basename(this.filePath)}: ${validation.error.message}. Attempting self-repair.`
      );
      if (typeof parsed === "object" && parsed !== null) {
        const defaults = this.defaultFactory();
        const merged = { ...defaults, ...(parsed as Record<string, unknown>) };
        const repairedValidation = this.schema.safeParse(merged);
        if (repairedValidation.success) {
          logger.info(`Self-repair successful for ${path.basename(this.filePath)}.`);
          if (!dryRun) {
            await this.save(repairedValidation.data);
          }
          return repairedValidation.data;
        }
      }

      // If self-repair failed, back up and return defaults
      await this.createBackup();
      const defaults = this.defaultFactory();
      if (!dryRun) {
        await this.save(defaults);
      }
      return defaults;
    } catch (err) {
      logger.error(`Failed to load ${this.filePath}:`, err);
      return this.defaultFactory();
    }
  }

  async save(data: T): Promise<void> {
    const dir = path.dirname(this.filePath);
    await fs.mkdir(dir, { recursive: true });

    // Validate before saving
    const validation = this.schema.safeParse(data);
    if (!validation.success) {
      throw new Error(
        `Cannot save invalid configuration to ${this.filePath}: ${validation.error.message}`
      );
    }

    const tempPath = `${this.filePath}.tmp.${process.pid}.${Date.now()}`;
    const serialized = JSON.stringify(validation.data, null, 2);

    await fs.writeFile(tempPath, serialized, "utf-8");
    await fs.rename(tempPath, this.filePath);
  }

  private async createBackup(): Promise<void> {
    try {
      const now = new Date();
      const timestamp = now
        .toISOString()
        .replace(/[-:]/g, "")
        .replace(/\..+/, "")
        .replace("T", "_");
      const backupPath = `${this.filePath}.${timestamp}.bak`;
      await fs.copyFile(this.filePath, backupPath);
      logger.info(`Created configuration backup: ${backupPath}`);
    } catch (err) {
      logger.error(`Failed to create backup for ${this.filePath}:`, err);
    }
  }
}
