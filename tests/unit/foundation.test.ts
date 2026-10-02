import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as path from "node:path";
import * as fs from "node:fs/promises";
import { Application } from "../../src/app";
import { logger } from "../../src/core/logger";

describe("Foundation: Application Lifecycle", () => {
  const scratchDir = path.join(process.cwd(), "tests", "scratch", "foundation_test");

  beforeEach(async () => {
    await fs.rm(scratchDir, { recursive: true, force: true });
    await fs.mkdir(path.join(scratchDir, "data"), { recursive: true });
    await fs.writeFile(
      path.join(scratchDir, "data", "bot_config.json"),
      JSON.stringify({ server_directory: "./mc-server" }, null, 2)
    );
    await fs.writeFile(
      path.join(scratchDir, "data", "user_config.json"),
      JSON.stringify({}, null, 2)
    );
  });

  afterEach(async () => {
    await fs.rm(scratchDir, { recursive: true, force: true });
  });

  it("transitions states from stopped to running and back to stopped", async () => {
    const app = new Application({
      simulationMode: true,
      projectRoot: scratchDir,
      skipDiscord: true
    });
    expect(app.getState()).toBe("stopped");

    await app.start();
    expect(app.getState()).toBe("running");

    await app.stop();
    expect(app.getState()).toBe("stopped");
  });

  it("executes registered shutdown hooks in reverse order", async () => {
    const app = new Application({
      simulationMode: true,
      projectRoot: scratchDir,
      skipDiscord: true
    });
    const order: number[] = [];

    app.registerShutdownHook(async () => {
      order.push(1);
    });

    app.registerShutdownHook(async () => {
      order.push(2);
    });

    await app.start();
    await app.stop();

    expect(order).toEqual([2, 1]);
  });

  it("handles shutdown hook errors gracefully without crashing stop sequence", async () => {
    const app = new Application({
      simulationMode: true,
      projectRoot: scratchDir,
      skipDiscord: true
    });
    const order: number[] = [];

    app.registerShutdownHook(async () => {
      throw new Error("Hook failure");
    });

    app.registerShutdownHook(async () => {
      order.push(1);
    });

    await app.start();
    await app.stop();

    expect(app.getState()).toBe("stopped");
    expect(order).toEqual([1]);
  });
});

describe("Foundation: Logger", () => {
  it("logs messages with correct levels without crashing", () => {
    const consoleSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    logger.info("Test message");
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });
});
