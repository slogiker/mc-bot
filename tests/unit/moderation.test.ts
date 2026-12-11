import { describe, it, expect } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ModerationService } from "../../src/minecraft/moderation.service";

describe("moderation", () => {
  it("sends a structured mutation without retry and persists its history", async () => {
    const dir = await mkdtemp(join(tmpdir(), "moderation-"));
    try {
      const calls: unknown[] = [];
      const service = new ModerationService({ sendCommand: async (...args) => { calls.push(args); return { success: true, response: "Kicked Test_1" }; } }, join(dir, "history.jsonl"), { canModerate: () => true, isOwner: () => false });
      const result = await service.execute({ action: "kick", player: "Test_1" }, "admin");
      expect(calls).toEqual([["kick Test_1", { retry: false }]]);
      expect(result.transportSuccess).toBe(true);
      const history = await service.history();
      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject({ actor: "admin", action: "kick", player: "Test_1", status: "responded", response: "Kicked Test_1" });
      expect((await readFile(join(dir, "history.jsonl"), "utf8")).trim().split("\n")).toHaveLength(2);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it("maps every allowed action to a fixed Minecraft command", async () => {
    const dir = await mkdtemp(join(tmpdir(), "moderation-"));
    try {
      const calls: string[] = [];
      const service = new ModerationService({ sendCommand: async (cmd, options) => { expect(options).toEqual({ retry: false }); calls.push(cmd); return { success: true, response: "ok" }; } }, join(dir, "history"), { canModerate: () => true, isOwner: () => true });
      for (const action of ["kick", "whitelist-add", "whitelist-remove", "ban", "pardon", "op", "deop"] as const) await service.execute({ action, player: "Player" }, "owner");
      expect(calls).toEqual(["kick Player", "whitelist add Player", "whitelist remove Player", "ban Player", "pardon Player", "op Player", "deop Player"]);
      expect(await service.history()).toHaveLength(7);
      const reopened = new ModerationService({ sendCommand: async () => { throw new Error("not called"); } }, join(dir, "history"), { canModerate: () => false, isOwner: () => false });
      expect(await reopened.history()).toHaveLength(7);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it("rejects injection, unknown actions, and unauthorized actors before writing or sending", async () => {
    const dir = await mkdtemp(join(tmpdir(), "moderation-"));
    try {
      let sends = 0;
      const service = new ModerationService({ sendCommand: async () => { sends++; return { success: true, response: "ok" }; } }, join(dir, "history"), { canModerate: actor => actor === "mod", isOwner: () => false });
      for (const player of ["", "a b", "@a", "a\nstop", "abcdefghijklmnopq", "é"]) await expect(service.execute({ action: "kick", player }, "mod")).rejects.toThrow();
      await expect(service.execute({ action: "toString" as never, player: "Steve" }, "mod")).rejects.toThrow();
      await expect(service.execute({ action: "kick", player: "Steve" }, "stranger")).rejects.toThrow("Forbidden");
      for (const action of ["op", "deop"] as const) await expect(service.execute({ action, player: "Steve" }, "mod")).rejects.toThrow("Owner required");
      expect(sends).toBe(0);
      expect(await service.history()).toEqual([]);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it("records unknown outcomes and never retries a thrown transport error", async () => {
    const dir = await mkdtemp(join(tmpdir(), "moderation-"));
    try {
      let sends = 0;
      const service = new ModerationService({ sendCommand: async () => { sends++; throw new Error("disconnected"); } }, join(dir, "history"), { canModerate: () => true, isOwner: () => true });
      const result = await service.execute({ action: "ban", player: "Steve" }, "owner");
      expect(result.transportSuccess).toBe(false);
      expect(sends).toBe(1);
      expect((await service.history())[0]).toMatchObject({ status: "unknown" });
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it("does not send if the initial audit cannot be written", async () => {
    const dir = await mkdtemp(join(tmpdir(), "moderation-"));
    try {
      let sends = 0;
      const service = new ModerationService({ sendCommand: async () => { sends++; return { success: true, response: "ok" }; } }, dir, { canModerate: () => true, isOwner: () => true });
      await expect(service.execute({ action: "kick", player: "Steve" }, "owner")).rejects.toThrow();
      expect(sends).toBe(0);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});
