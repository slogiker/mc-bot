// Tests for archive verification and world restore.
// A backup is only worth having if it can be opened and put back, so every failure
// mode here must leave the live world untouched.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { RestoreService } from "../../src/backups/restore.service";

const run = promisify(execFile);
const scratch = path.join(process.cwd(), "tests", "scratch", "restore-test");

async function commandExists(binary: string): Promise<boolean> {
  try {
    await run(binary, ["--version"]);
    return true;
  } catch {
    return false;
  }
}

const zstdAvailable = await commandExists("zstd");

async function makeWorld(directory: string, levelBytes = 1200): Promise<void> {
  await fs.mkdir(path.join(directory, "region"), { recursive: true });
  await fs.writeFile(path.join(directory, "level.dat"), Buffer.alloc(levelBytes, 0x1f));
  await fs.writeFile(path.join(directory, "region", "r.0.0.mca"), Buffer.alloc(8192, 0x2a));
}

async function makeArchive(archivePath: string, sourceParent: string, names: string[]): Promise<void> {
  const tarPath = `${archivePath}.tar`;
  await run("tar", ["-cf", tarPath, "-C", sourceParent, ...names]);
  await run("zstd", ["-19", "-q", "-f", tarPath, "-o", archivePath]);
  await fs.rm(tarPath, { force: true });
}

describe("RestoreService", () => {
  let serverDir: string;
  let archiveDir: string;
  let service: RestoreService;

  beforeEach(async () => {
    await fs.rm(scratch, { recursive: true, force: true });
    serverDir = path.join(scratch, "mc-server");
    archiveDir = path.join(scratch, "backups");
    await fs.mkdir(serverDir, { recursive: true });
    await fs.mkdir(archiveDir, { recursive: true });
    service = new RestoreService();
  });

  afterEach(async () => {
    await fs.rm(scratch, { recursive: true, force: true });
  });

  it.runIf(zstdAvailable)("accepts a complete world archive", async () => {
    const source = path.join(scratch, "source");
    await makeWorld(path.join(source, "world"));
    const archive = path.join(archiveDir, "backup_auto_2026-01-01_03-00.tar.zst");
    await makeArchive(archive, source, ["world"]);

    const report = await service.verifyArchive(archive);

    expect(report.ok).toBe(true);
    expect(report.errors).toEqual([]);
    expect(report.hasLevelDat).toBe(true);
    expect(report.levelDatBytes).toBe(1200);
    expect(report.regionFiles).toBe(1);
  });

  it.runIf(zstdAvailable)("rejects a truncated level.dat", async () => {
    const source = path.join(scratch, "source");
    await makeWorld(path.join(source, "world"), 24);
    const archive = path.join(archiveDir, "truncated.tar.zst");
    await makeArchive(archive, source, ["world"]);

    const report = await service.verifyArchive(archive);

    expect(report.ok).toBe(false);
    expect(report.errors.join(" ")).toContain("level.dat");
  });

  it.runIf(zstdAvailable)("rejects an archive with no region files", async () => {
    const source = path.join(scratch, "source");
    const world = path.join(source, "world");
    await fs.mkdir(world, { recursive: true });
    await fs.writeFile(path.join(world, "level.dat"), Buffer.alloc(1200, 0x1f));
    const archive = path.join(archiveDir, "empty-world.tar.zst");
    await makeArchive(archive, source, ["world"]);

    const report = await service.verifyArchive(archive);

    expect(report.ok).toBe(false);
    expect(report.errors.join(" ")).toContain("region");
  });

  it.runIf(zstdAvailable)("rejects member paths that escape the extract directory", async () => {
    const source = path.join(scratch, "source");
    await makeWorld(path.join(source, "world"));
    await fs.writeFile(path.join(source, "escape.txt"), "x");
    const tarPath = path.join(scratch, "slip.tar");
    // Tar stores the name verbatim, so this member tries to write outside the target.
    await run("tar", ["-cf", tarPath, "-C", source, "world"]);
    await run("tar", ["-rf", tarPath, "--transform", "s|escape.txt|../escape.txt|", "-C", source, "escape.txt"]);
    const archive = path.join(archiveDir, "slip.tar.zst");
    await run("zstd", ["-q", "-f", tarPath, "-o", archive]);

    const report = await service.verifyArchive(archive);

    expect(report.ok).toBe(false);
    expect(report.errors.join(" ")).toContain("..");
  });

  it.runIf(zstdAvailable)("restores a world and keeps the previous one aside", async () => {
    await makeWorld(path.join(serverDir, "world"), 2000);
    await fs.writeFile(path.join(serverDir, "world", "session.lock"), "live");
    const source = path.join(scratch, "source");
    await makeWorld(path.join(source, "world"));
    await fs.writeFile(path.join(source, "world", "level.dat"), Buffer.alloc(1400, 0x5a));
    const archive = path.join(archiveDir, "restore-me.tar.zst");
    await makeArchive(archive, source, ["world"]);

    const result = await service.restore(archive, { serverDirectory: serverDir });

    expect(result.success).toBe(true);
    expect(result.restoredDirectories).toEqual(["world"]);
    const restoredLevel = await fs.stat(path.join(serverDir, "world", "level.dat"));
    expect(restoredLevel.size).toBe(1400);
    // The live world is preserved, not deleted.
    const previous = result.previousPaths[0]!;
    expect(path.basename(previous)).toMatch(/^world\.pre-restore-/);
    expect((await fs.stat(path.join(previous, "session.lock"))).isFile()).toBe(true);
    // No staging directory survives.
    const leftovers = (await fs.readdir(serverDir)).filter((name) => name.startsWith(".restore-"));
    expect(leftovers).toEqual([]);
  });

  it.runIf(zstdAvailable)("restores separate dimension directories together", async () => {
    await makeWorld(path.join(serverDir, "world"), 2000);
    await makeWorld(path.join(serverDir, "world_nether"), 2000);
    const source = path.join(scratch, "source");
    await makeWorld(path.join(source, "world"));
    await makeWorld(path.join(source, "world_nether"));
    await fs.writeFile(path.join(source, "world_nether", "marker.txt"), "nether");
    const archive = path.join(archiveDir, "dimensions.tar.zst");
    await makeArchive(archive, source, ["world", "world_nether"]);

    const result = await service.restore(archive, { serverDirectory: serverDir });

    expect(result.success).toBe(true);
    expect(result.restoredDirectories.sort()).toEqual(["world", "world_nether"]);
    expect(await fs.readFile(path.join(serverDir, "world_nether", "marker.txt"), "utf8")).toBe("nether");
  });

  it.runIf(zstdAvailable)("refuses to touch the world when verification fails", async () => {
    await makeWorld(path.join(serverDir, "world"), 2000);
    const before = await fs.readFile(path.join(serverDir, "world", "level.dat"));
    const source = path.join(scratch, "source");
    await makeWorld(path.join(source, "world"), 24);
    const archive = path.join(archiveDir, "broken.tar.zst");
    await makeArchive(archive, source, ["world"]);

    const result = await service.restore(archive, { serverDirectory: serverDir });

    expect(result.success).toBe(false);
    expect(result.message).toContain("level.dat");
    expect((await fs.readFile(path.join(serverDir, "world", "level.dat"))).equals(before)).toBe(true);
    expect((await fs.readdir(serverDir)).filter((name) => name.includes("pre-restore"))).toEqual([]);
  });

  it.runIf(zstdAvailable)("reports a missing archive without throwing", async () => {
    const report = await service.verifyArchive(path.join(archiveDir, "nope.tar.zst"));
    expect(report.ok).toBe(false);
    expect(report.errors.length).toBeGreaterThan(0);

    const result = await service.restore(path.join(archiveDir, "nope.tar.zst"), { serverDirectory: serverDir });
    expect(result.success).toBe(false);
  });

  it.runIf(zstdAvailable)("rejects archive formats it cannot restore", async () => {
    const zipPath = path.join(archiveDir, "old.zip");
    await fs.writeFile(zipPath, Buffer.from("PK\x03\x04 not a tar"));
    const report = await service.verifyArchive(zipPath);
    expect(report.ok).toBe(false);
    expect(report.errors.join(" ")).toContain("tar.zst");
  });
});
