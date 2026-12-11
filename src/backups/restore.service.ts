import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { logger } from "../core/logger";

const run = promisify(execFile);

export interface ArchiveReport {
  ok: boolean;
  errors: string[];
  entryCount: number;
  totalBytes: number;
  hasLevelDat: boolean;
  levelDatBytes: number;
  regionFiles: number;
}

export interface RestoreOptions {
  serverDirectory: string;
}

export interface RestoreResult {
  success: boolean;
  message: string;
  restoredDirectories: string[];
  previousPaths: string[];
  report: ArchiveReport;
}

interface ArchiveEntry {
  name: string;
  isDirectory: boolean;
  size: number;
}

const WORLD_MARKER = "level.dat";
const MINIMUM_LEVEL_DAT_BYTES = 512;

function emptyReport(errors: string[]): ArchiveReport {
  return { ok: false, errors, entryCount: 0, totalBytes: 0, hasLevelDat: false, levelDatBytes: 0, regionFiles: 0 };
}

/**
 * Verifies and restores world archives produced by the backup service.
 *
 * The live world is never deleted: the current directories are moved aside to
 * `<name>.pre-restore-<timestamp>` before the staged copy takes their place, and any failure
 * after that point puts the original directories back. The caller is responsible for making
 * sure Minecraft is stopped.
 */
export class RestoreService {
  public async verifyArchive(archivePath: string): Promise<ArchiveReport> {
    if (!archivePath.toLowerCase().endsWith(".tar.zst")) {
      return emptyReport([`Only .tar.zst archives can be verified and restored, got ${path.basename(archivePath)}.`]);
    }

    const stats = await fs.stat(archivePath).catch(() => null);
    if (!stats?.isFile()) return emptyReport([`Archive not found: ${path.basename(archivePath)}.`]);
    if (stats.size === 0) return emptyReport([`Archive is empty: ${path.basename(archivePath)}.`]);

    let entries: ArchiveEntry[];
    try {
      entries = await this.listEntries(archivePath);
    } catch (error) {
      return emptyReport([`The archive cannot be read: ${error instanceof Error ? error.message : String(error)}`]);
    }

    return this.assess(entries);
  }

  public async restore(archivePath: string, options: RestoreOptions): Promise<RestoreResult> {
    const report = await this.verifyArchive(archivePath);
    if (!report.ok) {
      return {
        success: false,
        message: `Archive verification failed, nothing was changed: ${report.errors.join(" ")}`,
        restoredDirectories: [],
        previousPaths: [],
        report
      };
    }

    const serverDirectory = options.serverDirectory;
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const staging = path.join(serverDirectory, `.restore-${timestamp}`);
    const entries = await this.listEntries(archivePath);
    const topLevel = this.topLevelDirectories(entries);

    const previousPaths: string[] = [];
    const movedIn: string[] = [];

    try {
      await fs.mkdir(staging, { recursive: true });
      await run("tar", ["-xf", archivePath, "-C", staging, "--zstd", "--no-same-owner"], { maxBuffer: 16 * 1024 * 1024 });

      const staged = await this.resolveStagedDirectories(staging, topLevel);
      if (staged.length === 0) throw new Error("The archive does not contain a world directory.");

      for (const { name, stagedPath } of staged) {
        const target = path.join(serverDirectory, name);
        const existing = await fs.stat(target).catch(() => null);
        if (existing?.isDirectory()) {
          const previous = `${target}.pre-restore-${timestamp}`;
          await fs.rename(target, previous);
          previousPaths.push(previous);
        } else if (existing) {
          throw new Error(`${target} exists and is not a directory.`);
        }
        await fs.rename(stagedPath, target);
        movedIn.push(name);
      }

      logger.info(`RestoreService: restored ${movedIn.join(", ")} into ${serverDirectory}.`);
      return {
        success: true,
        message: `Restored ${movedIn.join(", ")}. Start the server when ready; the previous world was kept for rollback.`,
        restoredDirectories: movedIn,
        previousPaths,
        report
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.rollBack(serverDirectory, staging, movedIn, previousPaths);
      logger.warn(`RestoreService: restore failed: ${message}`);
      return {
        success: false,
        message: `Restore failed and the previous world was put back: ${message}. Keep Minecraft stopped until this is resolved.`,
        restoredDirectories: [],
        previousPaths,
        report
      };
    } finally {
      await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /** Parse `tar -tvf` output so verification never has to write to disk. */
  private async listEntries(archivePath: string): Promise<ArchiveEntry[]> {
    const { stdout } = await run("tar", ["-tvf", archivePath, "--zstd"], { maxBuffer: 32 * 1024 * 1024 });
    const entries: ArchiveEntry[] = [];
    for (const line of stdout.split("\n")) {
      if (!line.trim()) continue;
      const match = line.match(/^([dlchpsb-])[rwxsStT-]{9}\s+\S+\s+(\d+)\s+\S+\s+\S+\s+(.*)$/);
      if (!match) continue;
      const name = match[3]!.replace(/\s+->\s+.*$/, "").trim();
      if (!name) continue;
      entries.push({ name, isDirectory: match[1] === "d", size: Number(match[2]) });
    }
    if (entries.length === 0) throw new Error("The archive contains no readable entries.");
    return entries;
  }

  private assess(entries: ArchiveEntry[]): ArchiveReport {
    const errors: string[] = [];
    let levelDatBytes = 0;
    let regionFiles = 0;
    let totalBytes = 0;

    for (const entry of entries) {
      const segments = entry.name.split("/").filter(Boolean);
      if (entry.name.startsWith("/") || entry.name.includes("\\") || segments.includes("..")) {
        errors.push(`Refusing unsafe archive member: ${entry.name}.`);
        continue;
      }
      totalBytes += entry.size;
      if (segments[segments.length - 1] === WORLD_MARKER) levelDatBytes = Math.max(levelDatBytes, entry.size);
      if (entry.name.endsWith(".mca")) regionFiles += 1;
    }

    if (levelDatBytes === 0) errors.push(`No ${WORLD_MARKER} found in the archive.`);
    else if (levelDatBytes < MINIMUM_LEVEL_DAT_BYTES) {
      errors.push(`${WORLD_MARKER} is only ${levelDatBytes} bytes, which means a truncated or never-generated world.`);
    }
    if (regionFiles === 0) errors.push("No region (.mca) files found, so the archive holds no generated terrain.");

    return {
      ok: errors.length === 0,
      errors,
      entryCount: entries.length,
      totalBytes,
      hasLevelDat: levelDatBytes > 0,
      levelDatBytes,
      regionFiles
    };
  }

  /** Directory names at the archive root, e.g. world, world_nether, world_the_end. */
  private topLevelDirectories(entries: ArchiveEntry[]): string[] {
    const names = new Set<string>();
    for (const entry of entries) {
      const segments = entry.name.split("/").filter(Boolean);
      if (segments.length === 1 && entry.isDirectory) names.add(segments[0]!);
      else if (segments.length > 1) names.add(segments[0]!);
    }
    return [...names].filter((name) => name !== "." && name !== "..").sort();
  }

  private async resolveStagedDirectories(staging: string, candidates: string[]): Promise<Array<{ name: string; stagedPath: string }>> {
    const resolved: Array<{ name: string; stagedPath: string }> = [];
    for (const name of candidates) {
      const stagedPath = path.join(staging, name);
      const stats = await fs.stat(stagedPath).catch(() => null);
      if (stats?.isDirectory()) resolved.push({ name, stagedPath });
    }
    return resolved;
  }

  /** Put the original world directories back after a partially applied restore. */
  private async rollBack(serverDirectory: string, staging: string, movedIn: string[], previousPaths: string[]): Promise<void> {
    for (const name of [...movedIn].reverse()) {
      const target = path.join(serverDirectory, name);
      const displaced = path.join(staging, `displaced-${name}`);
      try {
        await fs.rename(target, displaced);
      } catch {
        // Nothing was moved in for this name; nothing to undo.
      }
    }
    for (const previous of [...previousPaths].reverse()) {
      const name = path.basename(previous).split(".pre-restore-")[0]!;
      const target = path.join(serverDirectory, name);
      try {
        await fs.rename(previous, target);
      } catch (error) {
        logger.warn(`RestoreService: could not put ${name} back: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}
