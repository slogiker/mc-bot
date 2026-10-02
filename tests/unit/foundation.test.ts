import { describe, it, expect, vi } from "vitest";
import { Application } from "../../src/app";
import { logger } from "../../src/core/logger";

describe("Foundation: Application Lifecycle", () => {
  it("transitions states from stopped to running and back to stopped", async () => {
    const app = new Application();
    expect(app.getState()).toBe("stopped");

    await app.start();
    expect(app.getState()).toBe("running");

    await app.stop();
    expect(app.getState()).toBe("stopped");
  });

  it("executes registered shutdown hooks in reverse order", async () => {
    const app = new Application();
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
    const app = new Application();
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
