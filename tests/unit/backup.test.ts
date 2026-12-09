import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "fs/promises";
import path from "path";
import os from "os";
import { BackupService } from "../../src/backups/backup.service";
import { TaskScheduler } from "../../src/backups/scheduler";
import { ConfigService } from "../../src/config/config.service";
import { MinecraftService } from "../../src/minecraft/minecraft.service";
import { MockServerManager } from "../../src/minecraft/mock-server.manager";
import { RconService } from "../../src/minecraft/rcon.service";
import { LogDispatcher } from "../../src/minecraft/log-dispatcher";

describe("Phase 5: Backups and Scheduled Tasks", () => {
  let tempDir: string;
  let mcServerDir: string;
  let worldDir: string;
  let configService: ConfigService;
  let backupService: BackupService;
  let mockServer: MockServerManager;
  let logDispatcher: LogDispatcher;
  let rconService: RconService;
  let mcService: MinecraftService;
  let scheduler: TaskScheduler;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "mc-bot-backup-test-"));
    mcServerDir = path.join(tempDir, "mc-server");
    worldDir = path.join(mcServerDir, "world");

    await fs.mkdir(worldDir, { recursive: true });
    await fs.writeFile(path.join(worldDir, "level.dat"), "mock_world_data", "utf-8");
    await fs.writeFile(path.join(worldDir, "session.lock"), "lock_content", "utf-8");

    configService = new ConfigService(tempDir);
    await configService.init(true);

    backupService = new BackupService(configService, tempDir);
    await backupService.init();

    mockServer = new MockServerManager();
    const logFile = path.join(tempDir, "logs", "latest.log");
    logDispatcher = new LogDispatcher(logFile);
    rconService = new RconService("127.0.0.1", 25575, () => "test_pass");
    mcService = new MinecraftService(mockServer, rconService, logDispatcher, configService);

    scheduler = new TaskScheduler(backupService, mcService, configService);
  });

  afterEach(async () => {
    scheduler.stop();
    await mcService.stop();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("creates an automated backup with valid tar.zst format", async () => {
    const res = await backupService.createBackup(undefined, { skipNasShipping: true });

    expect(res.success).toBe(true);
    expect(res.filename).toMatch(/^backup_auto_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}\.tar\.zst$/);
    expect(res.filepath).toBeDefined();

    // Verify file exists on disk and is non-empty
    const stat = await fs.stat(res.filepath);
    expect(stat.size).toBeGreaterThan(0);
    expect(res.sizeBeforeBytes).toBeGreaterThan(0);
    expect(res.sizeAfterBytes).toBeGreaterThan(0);
  });

  it("creates a custom named backup in custom folder", async () => {
    const res = await backupService.createBackup("pre_boss_fight", { skipNasShipping: true });

    expect(res.success).toBe(true);
    expect(res.filename).toContain("custom_backup-pre_boss_fight-");
    expect(res.filepath).toContain("custom");

    const stat = await fs.stat(res.filepath);
    expect(stat.size).toBeGreaterThan(0);
  });

  it("fails gracefully if world directory is missing", async () => {
    await fs.rm(worldDir, { recursive: true, force: true });

    const res = await backupService.createBackup(undefined, { skipNasShipping: true });

    expect(res.success).toBe(false);
    expect(res.error).toContain("World directory not found");
  });

  it("lists backups ordered by creation date newest first", async () => {
    await backupService.createBackup("first", { skipNasShipping: true });
    // small delay to distinguish timestamps
    await new Promise((resolve) => setTimeout(resolve, 100));
    await backupService.createBackup("second", { skipNasShipping: true });

    const list = await backupService.listBackups();
    expect(list.length).toBe(2);
    expect(list[0]?.filename).toContain("second");
    expect(list[1]?.filename).toContain("first");
  });

  it("locates backup file path correctly by filename", async () => {
    const res = await backupService.createBackup("findme", { skipNasShipping: true });
    const located = await backupService.getBackupFilePath(res.filename);

    expect(located).toBe(res.filepath);

    const nonExistent = await backupService.getBackupFilePath("does_not_exist.tar.zst");
    expect(nonExistent).toBeNull();
  });

  it("cleans up expired auto backups while strictly preserving custom backups", async () => {
    // Create an auto backup and a custom backup
    const autoRes = await backupService.createBackup(undefined, { skipNasShipping: true });
    const customRes = await backupService.createBackup("keep_forever", { skipNasShipping: true });

    // Manually age the files to 10 days ago
    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    await fs.utimes(autoRes.filepath, tenDaysAgo, tenDaysAgo);
    await fs.utimes(customRes.filepath, tenDaysAgo, tenDaysAgo);

    // Run cleanup with 7-day retention
    const deletedCount = await backupService.cleanupLocalBackups(7);
    expect(deletedCount).toBe(1);

    // Auto backup should be deleted
    const autoExists = await fs
      .access(autoRes.filepath)
      .then(() => true)
      .catch(() => false);
    expect(autoExists).toBe(false);

    // Custom backup must NEVER be deleted
    const customExists = await fs
      .access(customRes.filepath)
      .then(() => true)
      .catch(() => false);
    expect(customExists).toBe(true);
  });

  it("schedules daily backups and prevents duplicate runs on the same date", async () => {
    // Mock current time matching backup_time ("03:00")
    const mockDate = new Date("2026-10-02T03:00:00");

    const firstRun = await scheduler.checkScheduledTasks(mockDate);
    expect(firstRun.ranBackup).toBe(true);

    // Second check at the exact same minute or date
    const secondRun = await scheduler.checkScheduledTasks(mockDate);
    expect(secondRun.ranBackup).toBe(false); // Duplicate run prevented!
  });

  it("schedules daily restarts when server is online and prevents duplicates", async () => {
    await mcService.start();

    // Mock current time matching restart_time ("04:00")
    const mockDate = new Date("2026-10-02T04:00:00");

    const firstRun = await scheduler.checkScheduledTasks(mockDate);
    expect(firstRun.ranRestart).toBe(true);

    const secondRun = await scheduler.checkScheduledTasks(mockDate);
    expect(secondRun.ranRestart).toBe(false); // Duplicate restart prevented!
  });

  it("manages timer start and stop without leaking intervals", () => {
    expect(() => {
      scheduler.start();
      scheduler.start(); // idempotent
      scheduler.stop();
      scheduler.stop();
    }).not.toThrow();
  });
});
