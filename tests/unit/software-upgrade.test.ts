// Tests for the staged server software installer.
// The point of this service is that a failed install can never leave a broken or
// half-written server jar: every failure path must restore the previous bytes.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { SoftwareService } from "../../src/integrations/software.service";

const scratch = path.join(process.cwd(), "tests", "scratch", "software-upgrade");
const jarMagic = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const oneMiB = 1024 * 1024;

function fakeJar(size = oneMiB + 512, fill = 0x2a): Buffer {
  const buffer = Buffer.alloc(size, fill);
  jarMagic.copy(buffer, 0);
  return buffer;
}

describe("SoftwareService", () => {
  let serverDir: string;
  let rollbackDir: string;
  let jarPath: string;
  const logger = { info: vi.fn(), warn: vi.fn() };

  beforeEach(async () => {
    await fs.rm(scratch, { recursive: true, force: true });
    serverDir = path.join(scratch, "mc-server");
    rollbackDir = path.join(scratch, "software-rollback");
    jarPath = path.join(serverDir, "server.jar");
    await fs.mkdir(serverDir, { recursive: true });
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await fs.rm(scratch, { recursive: true, force: true });
  });

  async function listDir(dir: string): Promise<string[]> {
    try {
      return (await fs.readdir(dir)).sort();
    } catch {
      return [];
    }
  }

  describe("checkUpdate", () => {
    it("reports an available update when a newer release exists", async () => {
      const service = new SoftwareService({ getLatestVersion: async () => "1.21.4" }, logger);
      expect(await service.checkUpdate("fabric", "1.21.1")).toEqual({
        platform: "fabric", installedVersion: "1.21.1", latestVersion: "1.21.4", updateAvailable: true
      });
    });

    it("fails closed for an unknown platform instead of guessing", async () => {
      const latest = vi.fn();
      const service = new SoftwareService({ getLatestVersion: latest }, logger);
      expect(await service.checkUpdate("bukkit", "1.21.1")).toEqual({
        platform: "vanilla", installedVersion: "1.21.1", latestVersion: null, updateAvailable: false
      });
      expect(await service.checkUpdate(null, "1.21.1")).toEqual({
        platform: "vanilla", installedVersion: "1.21.1", latestVersion: null, updateAvailable: false
      });
      expect(latest).not.toHaveBeenCalled();
    });

    it("does not claim an update when the installed version is unknown", async () => {
      const service = new SoftwareService({ getLatestVersion: async () => "1.21.4" }, logger);
      expect(await service.checkUpdate("paper", null)).toEqual({
        platform: "paper", installedVersion: null, latestVersion: "1.21.4", updateAvailable: false
      });
    });

    it("does not claim an update when the installed version equals the newest release", async () => {
      const service = new SoftwareService({ getLatestVersion: async () => "1.21.4" }, logger);
      expect((await service.checkUpdate("vanilla", "1.21.4")).updateAvailable).toBe(false);
    });
  });

  describe("install", () => {
    it("rejects a malformed or path-traversing version before touching the filesystem", async () => {
      const service = new SoftwareService({ getLatestVersion: async () => "1.21.4" }, logger);
      const download = vi.fn();
      for (const version of ["", "../1.21.1", "1.21.1/../../etc", "latest", "twenty", "1.21.1.1.1"]) {
        const result = await service.install(version, { serverDirectory: serverDir, rollbackDirectory: rollbackDir, download });
        expect(result.success).toBe(false);
      }
      expect(download).not.toHaveBeenCalled();
      expect(await listDir(serverDir)).toEqual([]);
    });

    it("keeps the existing jar byte-identical when the download is not a valid jar", async () => {
      const original = fakeJar(oneMiB, 0x11);
      await fs.writeFile(jarPath, original);
      const service = new SoftwareService({ getLatestVersion: async () => "1.21.4" }, logger);
      const download = async (_version: string, destination: string) => {
        await fs.writeFile(destination, Buffer.from("not a jar at all"));
      };

      const result = await service.install("1.21.4", { serverDirectory: serverDir, rollbackDirectory: rollbackDir, download });

      expect(result.success).toBe(false);
      expect((await fs.readFile(jarPath)).equals(original)).toBe(true);
      expect(await listDir(serverDir)).toEqual(["server.jar"]);
    });

    it("rejects a jar that is too small to be a server even with valid magic bytes", async () => {
      const original = fakeJar(oneMiB, 0x11);
      await fs.writeFile(jarPath, original);
      const service = new SoftwareService({ getLatestVersion: async () => "1.21.4" }, logger);
      const download = async (_version: string, destination: string) => {
        await fs.writeFile(destination, fakeJar(4096));
      };

      expect((await service.install("1.21.4", { serverDirectory: serverDir, rollbackDirectory: rollbackDir, download })).success).toBe(false);
      expect((await fs.readFile(jarPath)).equals(original)).toBe(true);
    });

    it("swaps in the new jar and keeps the previous one in the rollback directory", async () => {
      const original = fakeJar(oneMiB, 0x11);
      const replacement = fakeJar(oneMiB + 1024, 0x22);
      await fs.writeFile(jarPath, original);
      const service = new SoftwareService({ getLatestVersion: async () => "1.21.4" }, logger);
      const download = async (_version: string, destination: string) => {
        await fs.writeFile(destination, replacement);
      };

      const result = await service.install("1.21.4", { serverDirectory: serverDir, rollbackDirectory: rollbackDir, download });

      expect(result.success).toBe(true);
      expect(result.installedVersion).toBe("1.21.4");
      expect((await fs.readFile(jarPath)).equals(replacement)).toBe(true);
      expect(await listDir(serverDir)).toEqual(["server.jar"]);
      const backups = await listDir(rollbackDir);
      expect(backups).toHaveLength(1);
      expect((await fs.readFile(path.join(rollbackDir, backups[0]!))).equals(original)).toBe(true);
      expect(result.rollbackPath).toBe(path.join(rollbackDir, backups[0]!));
    });

    it("installs a fresh jar when the server directory is empty", async () => {
      const service = new SoftwareService({ getLatestVersion: async () => "1.21.4" }, logger);
      const download = async (_version: string, destination: string) => {
        await fs.writeFile(destination, fakeJar());
      };

      const result = await service.install("1.21.4", { serverDirectory: serverDir, rollbackDirectory: rollbackDir, download });

      expect(result.success).toBe(true);
      expect(result.rollbackPath).toBeUndefined();
      expect(await listDir(serverDir)).toEqual(["server.jar"]);
      expect(await listDir(rollbackDir)).toEqual([]);
    });

    it("keeps the installed jar when the swap cannot happen at all", async () => {
      const original = fakeJar(oneMiB, 0x11);
      await fs.writeFile(jarPath, original);
      // A directory squatting on the swap path makes the first rename fail.
      const swapPath = path.join(serverDir, "server.jar.rollback");
      await fs.mkdir(swapPath, { recursive: true });
      await fs.writeFile(path.join(swapPath, "keep.txt"), "not a jar");
      const service = new SoftwareService({ getLatestVersion: async () => "1.21.4" }, logger);
      const download = async (_version: string, destination: string) => {
        await fs.writeFile(destination, fakeJar(oneMiB + 2048, 0x22));
      };

      const result = await service.install("1.21.4", { serverDirectory: serverDir, rollbackDirectory: rollbackDir, download });

      expect(result.success).toBe(false);
      expect((await fs.readFile(jarPath)).equals(original)).toBe(true);
      expect(await fs.readFile(path.join(swapPath, "keep.txt"), "utf8")).toBe("not a jar");
    });

    it("reports the download callback failure without touching the installed jar", async () => {
      const original = fakeJar(oneMiB, 0x11);
      await fs.writeFile(jarPath, original);
      const service = new SoftwareService({ getLatestVersion: async () => "1.21.4" }, logger);
      const download = async () => {
        throw new Error("network down");
      };

      const result = await service.install("1.21.4", { serverDirectory: serverDir, rollbackDirectory: rollbackDir, download });

      expect(result.success).toBe(false);
      expect(result.message).toContain("network down");
      expect((await fs.readFile(jarPath)).equals(original)).toBe(true);
      expect(await listDir(serverDir)).toEqual(["server.jar"]);
    });
  });
});
