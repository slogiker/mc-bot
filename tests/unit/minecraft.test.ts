import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "fs/promises";
import path from "path";
import os from "os";
import { MockServerManager } from "../../src/minecraft/mock-server.manager";
import { LogDispatcher } from "../../src/minecraft/log-dispatcher";
import { RconService } from "../../src/minecraft/rcon.service";
import { MinecraftService } from "../../src/minecraft/minecraft.service";
import { ServerStateManager } from "../../src/minecraft/state";
import { ConfigService } from "../../src/config/config.service";

describe("Phase 4: Minecraft Core", () => {
  let tempDir: string;
  let logFile: string;
  let stateFile: string;
  let configService: ConfigService;
  let mockServer: MockServerManager;
  let logDispatcher: LogDispatcher;
  let rconService: RconService;
  let mcService: MinecraftService;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "mc-bot-minecraft-test-"));
    await fs.mkdir(path.join(tempDir, "data"), { recursive: true });
    await fs.mkdir(path.join(tempDir, "logs"), { recursive: true });

    logFile = path.join(tempDir, "logs", "latest.log");
    stateFile = path.join(tempDir, "bot_state.json");

    await fs.writeFile(logFile, "[12:00:00] [Server thread/INFO]: Starting minecraft server\n", "utf-8");

    configService = new ConfigService(tempDir);
    await configService.init(true);

    mockServer = new MockServerManager();
    logDispatcher = new LogDispatcher(logFile);
    rconService = new RconService("127.0.0.1", 25575, () => "test_password");

    mcService = new MinecraftService(mockServer, rconService, logDispatcher, configService);
  });

  afterEach(async () => {
    await mcService.stop();
    mcService.stopCrashMonitor();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("starts the server and sets status to running", async () => {
    expect(await mockServer.isRunning()).toBe(false);

    const res = await mcService.start();
    expect(res.success).toBe(true);
    expect(await mockServer.isRunning()).toBe(true);

    const status = await mcService.getStatus();
    expect(status.isRunning).toBe(true);
    expect(status.isIntentionallyStopped).toBe(false);
    expect(status.uptimeSeconds).toBeGreaterThanOrEqual(0);
  });

  it("prevents duplicate server starts", async () => {
    await mcService.start();
    const duplicate = await mcService.start();

    expect(duplicate.success).toBe(false);
    expect(duplicate.message).toContain("already running");
  });

  it("handles failed server start gracefully", async () => {
    mockServer.startupFailureMessage = "JAR file corrupted or missing";
    const res = await mcService.start();

    expect(res.success).toBe(false);
    expect(res.message).toBe("JAR file corrupted or missing");
    expect(await mockServer.isRunning()).toBe(false);
  });

  it("stops the server and sets intentional stop flag", async () => {
    await mcService.start();
    const stopRes = await mcService.stop();

    expect(stopRes.success).toBe(true);
    expect(await mockServer.isRunning()).toBe(false);

    const status = await mcService.getStatus();
    expect(status.isRunning).toBe(false);
    expect(status.isIntentionallyStopped).toBe(true);
    expect(status.uptimeSeconds).toBeNull();
  });

  it("performs emergency stop forcefully", async () => {
    await mcService.start();
    const res = await mcService.emergencyStop();

    expect(res.success).toBe(true);
    expect(await mockServer.isRunning()).toBe(false);
  });

  it("restarts the server cleanly", async () => {
    await mcService.start();
    const restartRes = await mcService.restart();

    expect(restartRes.success).toBe(true);
    expect(await mockServer.isRunning()).toBe(true);
  });

  it("dispatches commands and falls back to console if RCON is unavailable", async () => {
    await mcService.start();

    // RCON will fail because no server is listening on port 25575 in unit tests
    // MinecraftService must fall back to mockServer.sendCommand()
    const cmdRes = await mcService.sendCommand("whitelist add Player1");

    expect(cmdRes.success).toBe(true);
    expect(mockServer.lastSentCommand).toBe("whitelist add Player1");
  });

  it("detects unexpected crash and auto-restarts within retry limits", async () => {
    await mcService.start();
    expect(await mockServer.isRunning()).toBe(true);

    const crashEvents: any[] = [];
    mcService.on("server:crash-detected", (e) => crashEvents.push(e));

    // Simulate unexpected crash (not intentional stop)
    mockServer.simulateCrash();
    expect(await mockServer.isRunning()).toBe(false);
    expect(await mockServer.isIntentionallyStopped()).toBe(false);

    // Trigger crash check manually
    await mcService.checkCrashState();

    expect(crashEvents.length).toBe(1);
    expect(crashEvents[0].attempt).toBe(1);
    expect(await mockServer.isRunning()).toBe(true); // Auto-restarted!
  });

  it("stops auto-restarting when max auto-restart limit is reached", async () => {
    await mcService.start();

    const limitEvents: any[] = [];
    mcService.on("server:crash-limit-reached", (e) => limitEvents.push(e));

    const maxRetries = configService.getUserConfig().max_auto_restarts; // 3

    for (let i = 0; i < maxRetries; i++) {
      mockServer.simulateCrash();
      await mcService.checkCrashState();
    }

    expect(limitEvents.length).toBe(0);

    // One more crash exceeds the limit
    mockServer.simulateCrash();
    await mcService.checkCrashState();

    expect(limitEvents.length).toBe(1);
    expect(await mockServer.isRunning()).toBe(false);
  });

  it("manages state file persistence atomically", async () => {
    const stateManager = new ServerStateManager(stateFile);

    // Initial load when file does not exist
    const initial = await stateManager.load();
    expect(initial.intentional_stop).toBe(true);
    expect(initial.start_time).toBeNull();

    // Save running state
    await stateManager.save({
      intentional_stop: false,
      start_time: 1727871234,
    });

    const loaded = await stateManager.load();
    expect(loaded.intentional_stop).toBe(false);
    expect(loaded.start_time).toBe(1727871234);
  });

  it("log dispatcher stores lines and matches patterns correctly", async () => {
    logDispatcher.pushLine("[12:00:01] Done (2.456s)! For help, type 'help'");

    const recent = logDispatcher.getRecentLogs(10);
    expect(recent.length).toBeGreaterThan(0);
    expect(recent[0]).toContain("Done");

    // Pattern matching from buffer
    const foundInBuffer = await logDispatcher.waitForPattern("Done", 1000);
    expect(foundInBuffer).toBe(true);

    // Pattern matching from future lines
    const futurePromise = logDispatcher.waitForPattern("Player joined", 2000);
    logDispatcher.pushLine("[12:00:05] Player joined the game");
    const foundInFuture = await futurePromise;
    expect(foundInFuture).toBe(true);

    // Pattern matching timeout
    const timeoutResult = await logDispatcher.waitForPattern("NonExistentString", 100);
    expect(timeoutResult).toBe(false);
  });
});
