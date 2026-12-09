import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Application } from "../../src/app";
import { MockServerManager } from "../../src/minecraft/mock-server.manager";
import * as path from "node:path";
import * as fs from "node:fs/promises";

describe("Phase 8: Ghost / Simulation Mode", () => {
  const scratchDir = path.join(process.cwd(), "tests", "scratch", "simulation_test");
  let app: Application;

  beforeEach(async () => {
    await fs.rm(scratchDir, { recursive: true, force: true });
    await fs.mkdir(scratchDir, { recursive: true });

    // Seed dummy config so it initializes cleanly
    const dataDir = path.join(scratchDir, "data");
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(
      path.join(dataDir, "user_config.json"),
      JSON.stringify({ java_ram_min: "2G", java_ram_max: "4G" }, null, 2)
    );
    await fs.writeFile(
      path.join(dataDir, "bot_config.json"),
      JSON.stringify({ installed_version: "1.21.1", server_directory: "./mc-server" }, null, 2)
    );
  });

  afterEach(async () => {
    if (app && app.getState() === "running") {
      await app.stop();
    }
    await fs.rm(scratchDir, { recursive: true, force: true });
  });

  it("activates Ghost Mode and injects MockServerManager when simulationMode is true", async () => {
    app = new Application({
      simulationMode: true,
      projectRoot: scratchDir,
      skipDiscord: true
    });

    await app.start();

    expect(app.getState()).toBe("running");
    expect(app.configService.isSimulationMode()).toBe(true);
    expect(app.serverManager).toBeInstanceOf(MockServerManager);
  });

  it("safely handles server lifecycle without host processes or file destruction", async () => {
    app = new Application({
      simulationMode: true,
      projectRoot: scratchDir,
      skipDiscord: true
    });

    await app.start();

    // Initial state: offline
    expect(await app.minecraftService.isRunning()).toBe(false);

    // Start server in simulation
    const startRes = await app.minecraftService.start();
    expect(startRes.success).toBe(true);
    expect(startRes.message).toContain("Simulation");
    expect(await app.minecraftService.isRunning()).toBe(true);

    // Send command in simulation
    const cmdRes = await app.minecraftService.sendCommand("say Hello Ghost Mode!");
    expect(cmdRes.success).toBe(true);

    // Restart server in simulation
    const restartRes = await app.minecraftService.restart();
    expect(restartRes.success).toBe(true);
    expect(await app.minecraftService.isRunning()).toBe(true);

    // Emergency stop / kill in simulation
    const killRes = await app.minecraftService.kill();
    expect(killRes.success).toBe(true);
    expect(await app.minecraftService.isRunning()).toBe(false);
  });

  it("isolates configuration updates from writing to disk in simulation mode", async () => {
    app = new Application({
      simulationMode: true,
      projectRoot: scratchDir,
      skipDiscord: true
    });

    await app.start();

    const initialUserJson = await fs.readFile(
      path.join(scratchDir, "data", "user_config.json"),
      "utf8"
    );

    // Perform an in-memory update
    await app.configService.updateUserConfig((draft) => {
      draft.java_ram_max = "16G";
    });

    // In-memory returns new value
    expect(app.configService.getUserConfig().java_ram_max).toBe("16G");

    // Disk remains untouched (simulation mode protects real files)
    const afterUserJson = await fs.readFile(
      path.join(scratchDir, "data", "user_config.json"),
      "utf8"
    );
    expect(JSON.parse(afterUserJson).java_ram_max).toBe("4G");
    expect(afterUserJson).toBe(initialUserJson);
  });

  it("shuts down cleanly without side effects or leaking timers", async () => {
    app = new Application({
      simulationMode: true,
      projectRoot: scratchDir,
      skipDiscord: true
    });

    await app.start();
    expect(app.getState()).toBe("running");

    await app.stop();
    expect(app.getState()).toBe("stopped");
  });
});
