import { execFile } from "child_process";
import util from "util";
import fs from "fs/promises";
import path from "path";
import { BackupResult, BackupFileInfo, NasConfig } from "./types";
import { IConfigService } from "../config/types";
import { logger } from "../core/logger";

const execFileAsync = util.promisify(execFile);

export class BackupService {
  private readonly backupDir: string;
  private readonly autoDir: string;
  private readonly customDir: string;
  private readonly logsDir: string;
  private isBackupRunning = false;

  private nasConfig: NasConfig = {
    user: "",
    host: "",
    destDir: "",
    sshKeyPath: "~/.ssh/mc-bot-backup",
    retentionDays: 30,
  };

  constructor(
    private readonly configService: IConfigService,
    private readonly projectRoot: string = process.cwd(),
    private readonly pauseWorldSaves?: () => Promise<(() => Promise<void>) | undefined>
  ) {
    this.backupDir = path.join(this.projectRoot, "backups");
    this.autoDir = path.join(this.backupDir, "auto");
    this.customDir = path.join(this.backupDir, "custom");
    this.logsDir = path.join(this.projectRoot, "logs");
  }

  async init(): Promise<void> {
    await fs.mkdir(this.autoDir, { recursive: true });
    await fs.mkdir(this.customDir, { recursive: true });
    await fs.mkdir(this.logsDir, { recursive: true });
  }

  setNasConfig(config: Partial<NasConfig>): void {
    this.nasConfig = { ...this.nasConfig, ...config };
  }

  getNasConfig(): Readonly<NasConfig> {
    return this.nasConfig;
  }

  async createBackup(
    customName?: string,
    options?: {
      skipNasShipping?: boolean;
    }
  ): Promise<BackupResult> {
    if (this.isBackupRunning) {
      return {
        success: false,
        filename: "",
        filepath: "",
        error: "A backup is already in progress.",
      };
    }

    this.isBackupRunning = true;

    try {
      await this.init();

      const now = new Date();
      const timestamp = this.formatTimestamp(now);

      const isCustom = Boolean(customName && customName.trim());
      const safeCustomName = customName ? customName.trim().replace(/[^a-zA-Z0-9_-]/g, "_") : "";

      const basename = isCustom
        ? `custom_backup-${safeCustomName}-${timestamp}`
        : `backup_auto_${timestamp}`;
      const destDir = isCustom ? this.customDir : this.autoDir;
      let filename = `${basename}.tar.zst`;
      for (let duplicate = 1; await fs.access(path.join(destDir, filename)).then(() => true, () => false); duplicate++) {
        filename = `${basename}-${duplicate}.tar.zst`;
      }
      const destPath = path.join(destDir, filename);

      logger.info(`BackupService: Starting backup '${filename}'...`);

      const serverDir = path.resolve(this.resolveServerDir());
      const worldPath = path.resolve(serverDir, await this.configService.getWorldFolder());
      if (!worldPath.startsWith(serverDir + path.sep)) {
        throw new Error("The configured world directory must be inside the Minecraft server directory.");
      }
      const world = await fs.lstat(worldPath).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      if (!world?.isDirectory()) throw new Error(`World directory not found at ${worldPath}`);

      const resume = await this.pauseWorldSaves?.();
      let sizes;
      try {
        sizes = await this.archiveAndCompress(worldPath, destPath);
      } finally {
        await resume?.();
      }
      const { sizeBefore, sizeAfter } = sizes;
      logger.info(
        `BackupService: World archive created (${sizeBefore} B raw -> ${sizeAfter} B compressed).`
      );

      // 3. NAS Shipping
      let nasSuccess = false;
      let nasError: string | undefined;

      const ship = !options?.skipNasShipping && Boolean(this.nasConfig.host);
      if (ship) {
        const nasRes = await this.shipToNas(destPath);
        nasSuccess = nasRes.success;
        nasError = nasRes.error;
      }

      // 4. Log run
      await this.logRun(filename, sizeBefore, sizeAfter, nasSuccess, nasError);

      // 5. Retention cleanup
      if (!isCustom) {
        const localRetentionDays = this.configService.getUserConfig().backup_keep_days;
        await this.cleanupLocalBackups(localRetentionDays);

        if (nasSuccess && ship) {
          await this.cleanupNasBackups(this.nasConfig.retentionDays);
        } else if (ship) {
          logger.warn("BackupService: Remote shipping failed or skipped; NAS retention skipped.");
        }
      }

      return {
        success: true,
        filename,
        filepath: destPath,
        sizeBeforeBytes: sizeBefore,
        sizeAfterBytes: sizeAfter,
        nasTransferSuccess: nasSuccess,
        nasTransferError: nasError,
      };
    } catch (err: any) {
      logger.error("BackupService: Backup failed:", err);
      return {
        success: false,
        filename: "",
        filepath: "",
        error: err.message || String(err),
      };
    } finally {
      this.isBackupRunning = false;
    }
  }

  private resolveServerDir(): string {
    const rawDir = this.configService.getBotConfig().server_directory;
    return path.isAbsolute(rawDir) ? rawDir : path.join(this.projectRoot, rawDir);
  }

  private async archiveAndCompress(
    worldPath: string,
    destPath: string
  ): Promise<{ sizeBefore: number; sizeAfter: number }> {
    const tempTarPath = `${destPath}.tmp.tar`;

    try {
      // Create tar excluding session.lock
      const worldParent = path.dirname(worldPath);
      const worldBase = path.basename(worldPath);

      const worldNames = [worldBase];
      if (this.configService.getBotConfig().installed_platform === "paper") {
        for (const suffix of ["_nether", "_the_end"]) {
          const label = worldBase + suffix;
          const directory = await fs.stat(path.join(worldParent, label)).catch((error: NodeJS.ErrnoException) => {
            if (error.code === "ENOENT") return null;
            throw error;
          });
          if (directory?.isDirectory()) worldNames.push(label);
        }
      }

      await execFileAsync("tar", [
        "--exclude=session.lock",
        "-cf",
        tempTarPath,
        "-C",
        worldParent,
        "--",
        ...worldNames,
      ]);

      const statBefore = await fs.stat(tempTarPath);
      const sizeBefore = statBefore.size;

      // Compress using zstd -19
      await execFileAsync("zstd", ["-19", "-q", "-f", tempTarPath, "-o", destPath]);

      const statAfter = await fs.stat(destPath);
      const sizeAfter = statAfter.size;

      return { sizeBefore, sizeAfter };
    } finally {
      await fs.unlink(tempTarPath).catch(() => {});
    }
  }

  async shipToNas(localArchive: string): Promise<{ success: boolean; error?: string }> {
    const { user, host, destDir, sshKeyPath } = this.nasConfig;
    const remoteTarget = `${user}@${host}:${destDir}`;

    const rsyncArgs = [
      "-avz",
      "-e",
      `ssh -i ${sshKeyPath} -o BatchMode=yes -o StrictHostKeyChecking=no -o ConnectTimeout=10`,
      localArchive,
      remoteTarget,
    ];

    try {
      logger.info(`BackupService: Shipping backup to NAS (${remoteTarget})...`);
      await execFileAsync("rsync", rsyncArgs, { timeout: 180000 });
      logger.info("BackupService: Backup successfully shipped to NAS.");
      return { success: true };
    } catch (err: any) {
      const errMsg = err.stderr || err.message || "Unknown rsync failure";
      logger.warn(`BackupService: Failed to ship backup to NAS: ${errMsg}`);
      return { success: false, error: errMsg };
    }
  }

  async cleanupLocalBackups(cutoffDays?: number): Promise<number> {
    const days = cutoffDays ?? this.configService.getUserConfig().backup_keep_days;
    const cutoffTime = Date.now() - days * 24 * 60 * 60 * 1000;
    let deletedCount = 0;

    try {
      const files = await fs.readdir(this.autoDir);
      for (const file of files) {
        if (!file.endsWith(".tar.zst") && !file.endsWith(".zip")) {
          continue;
        }

        const filePath = path.join(this.autoDir, file);
        const stat = await fs.stat(filePath);

        if (stat.mtimeMs < cutoffTime) {
          await fs.unlink(filePath);
          deletedCount++;
          logger.info(`BackupService: Deleted expired auto backup '${file}' (${days} days retention).`);
        }
      }
    } catch (err) {
      logger.error("BackupService: Error during local backup cleanup:", err);
    }

    return deletedCount;
  }

  async cleanupNasBackups(cutoffDays = 30): Promise<number> {
    const { user, host, destDir, sshKeyPath } = this.nasConfig;
    logger.info(`BackupService: Checking NAS backups for cleanup (cutoff: ${cutoffDays} days)...`);

    try {
      const { stdout } = await execFileAsync("ssh", [
        "-i",
        sshKeyPath,
        "-o",
        "BatchMode=yes",
        "-o",
        "StrictHostKeyChecking=no",
        `${user}@${host}`,
        `ls -1 "${destDir}"`,
      ]);

      const lines = stdout.split("\n").map((l) => l.trim()).filter(Boolean);
      const cutoffTime = Date.now() - cutoffDays * 24 * 60 * 60 * 1000;
      const toDelete: string[] = [];

      for (const file of lines) {
        // Auto backups only: backup_auto_YYYY-MM-DD_HH-mm.tar.zst
        if (!file.startsWith("backup_auto_")) {
          continue;
        }

        const match = file.match(/^backup_auto_(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})(?:-\d+)?\.tar\.zst$/);
        if (match) {
          const fileDate = new Date(`${match[1]}T${match[2]}:${match[3]}:00`);
          if (!isNaN(fileDate.getTime()) && fileDate.getTime() < cutoffTime) {
            toDelete.push(file);
          }
        }
      }

      if (toDelete.length > 0) {
        const deleteArgs = toDelete.map((f) => `"${path.join(destDir, f)}"`).join(" ");
        await execFileAsync("ssh", [
          "-i",
          sshKeyPath,
          `${user}@${host}`,
          `rm -f ${deleteArgs}`,
        ], { timeout: 15_000 });
        logger.info(`BackupService: Deleted ${toDelete.length} expired NAS backups.`);
        return toDelete.length;
      }
    } catch (err) {
      logger.warn(`BackupService: Failed to cleanup NAS backups: ${err}`);
    }

    return 0;
  }

  async listBackups(): Promise<BackupFileInfo[]> {
    const list: BackupFileInfo[] = [];

    const scanDir = async (dirPath: string, type: "auto" | "custom") => {
      try {
        const entries = await fs.readdir(dirPath);
        for (const file of entries) {
          if (!file.endsWith(".tar.zst") && !file.endsWith(".zip")) {
            continue;
          }
          const fullPath = path.join(dirPath, file);
          const stat = await fs.stat(fullPath);
          list.push({
            filename: file,
            filepath: fullPath,
            type,
            sizeBytes: stat.size,
            createdAt: stat.mtime,
          });
        }
      } catch {
        // Directory may not exist yet
      }
    };

    await scanDir(this.autoDir, "auto");
    await scanDir(this.customDir, "custom");

    // Sort newest first
    return list.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async getBackupFilePath(filename: string): Promise<string | null> {
    const sanitized = path.basename(filename);
    const autoPath = path.join(this.autoDir, sanitized);
    const customPath = path.join(this.customDir, sanitized);

    if (
      await fs
        .access(autoPath)
        .then(() => true)
        .catch(() => false)
    ) {
      return autoPath;
    }

    if (
      await fs
        .access(customPath)
        .then(() => true)
        .catch(() => false)
    ) {
      return customPath;
    }

    return null;
  }

  private formatTimestamp(date: Date): string {
    const pad = (n: number) => String(n).padStart(2, "0");
    const yyyy = date.getFullYear();
    const mm = pad(date.getMonth() + 1);
    const dd = pad(date.getDate());
    const hh = pad(date.getHours());
    const min = pad(date.getMinutes());
    return `${yyyy}-${mm}-${dd}_${hh}-${min}`;
  }

  private async logRun(
    filename: string,
    sizeBefore: number,
    sizeAfter: number,
    nasSuccess: boolean,
    nasError?: string
  ): Promise<void> {
    const logPath = path.join(this.logsDir, "backup.log");
    const timestamp = new Date().toISOString().replace("T", " ").replace(/\..+/, "");
    const line = `[${timestamp}] file=${filename} raw=${sizeBefore} compressed=${sizeAfter} nas=${nasSuccess}${
      nasError ? ` nas_err="${nasError}"` : ""
    }\n`;

    await fs.appendFile(logPath, line, "utf-8").catch(() => {});
  }
}
