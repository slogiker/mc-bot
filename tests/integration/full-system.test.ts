import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Application } from "../../src/app";
import * as path from "node:path";
import * as fs from "node:fs/promises";

describe("Phase 9: Full System Integration Testing", () => {
  const scratchDir = path.join(process.cwd(), "tests", "scratch", "integration_test");
  let app: Application;

  beforeEach(async () => {
    await fs.rm(scratchDir, { recursive: true, force: true });
    await fs.mkdir(scratchDir, { recursive: true });

    // Seed dummy config
    const dataDir = path.join(scratchDir, "data");
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(
      path.join(dataDir, "user_config.json"),
      JSON.stringify(
        {
          java_ram_min: "2G",
          java_ram_max: "4G",
          backup_time: "04:00",
          restart_time: "05:00",
          backup_keep_days: 7,
          custom_ip: "play.integration.test"
        },
        null,
        2
      )
    );
    await fs.writeFile(
      path.join(dataDir, "bot_config.json"),
      JSON.stringify(
        {
          installed_version: "1.21.1",
          installed_platform: "paper",
          server_directory: "./mc-server",
          command_channel_id: "ch_commands",
          admin_role_id: "role_admin"
        },
        null,
        2
      )
    );

    // Create mc-server world directory for backup tests
    const worldDir = path.join(scratchDir, "mc-server", "world");
    await fs.mkdir(worldDir, { recursive: true });
    await fs.writeFile(path.join(worldDir, "level.dat"), "mock-level-data");
  });

  afterEach(async () => {
    if (app && app.getState() === "running") {
      await app.stop();
    }
    await fs.rm(scratchDir, { recursive: true, force: true });
  });

  it("orchestrates all services together in a simulated environment", async () => {
    app = new Application({
      simulationMode: true,
      projectRoot: scratchDir,
      skipDiscord: true
    });

    await app.start();
    expect(app.getState()).toBe("running");

    // 1. Verify Minecraft Service + MockServerManager integration
    expect(await app.minecraftService.isRunning()).toBe(false);
    const startRes = await app.minecraftService.start();
    expect(startRes.success).toBe(true);
    expect(await app.minecraftService.isRunning()).toBe(true);

    // 2. Verify Backup Engine executes without disrupting running server
    const backupRes = await app.backupService.createBackup("integration_run");
    expect(backupRes.success).toBe(true);
    expect(backupRes.filename).toContain("custom_backup-integration_run");

    const backups = await app.backupService.listBackups();
    expect(backups.length).toBeGreaterThan(0);
    expect(backups[0].filename).toBe(backupRes.filename);

    // 3. Verify JoinGuard + LinkService workflow
    vi.spyOn(app.mojangService, "verifyPremiumAccount").mockResolvedValue(false);
    await app.linkService.linkAccount("discord_999", "TesterPlayer", false);

    // Initial state: not within grace
    expect(await app.linkService.isWithinGrace("TesterPlayer")).toBe(false);

    // Player joins -> trigger challenge
    vi.spyOn(app.rconService, "sendCommand").mockResolvedValue({ success: true, response: "Kicked" });
    await app.joinGuardService.handlePlayerLogin("TesterPlayer", "uuid-123");

    const challenge = app.joinGuardService.getActiveChallenge("TesterPlayer");
    expect(challenge).toBeDefined();
    expect(challenge?.discord_id).toBe("discord_999");

    // Player submits verification code via /verify
    const verifyRes = await app.joinGuardService.verifyCode("discord_999", challenge!.code);
    expect(verifyRes.success).toBe(true);
    expect(await app.linkService.isWithinGrace("TesterPlayer")).toBe(true);

    // Subsequent login within grace window succeeds without challenge
    const challengeBefore = app.joinGuardService.getActiveChallenge("TesterPlayer");
    expect(challengeBefore).toBeUndefined();
    await app.joinGuardService.handlePlayerLogin("TesterPlayer", "uuid-123");
    expect(app.joinGuardService.getActiveChallenge("TesterPlayer")).toBeUndefined();

    // 4. Verify Server Restart and Clean Shutdown
    const restartRes = await app.minecraftService.restart();
    expect(restartRes.success).toBe(true);
    expect(await app.minecraftService.isRunning()).toBe(true);

    const stopRes = await app.minecraftService.stop();
    expect(stopRes.success).toBe(true);
    expect(await app.minecraftService.isRunning()).toBe(false);

    await app.stop();
    expect(app.getState()).toBe("stopped");
  });
});
