import fs from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createWriteStream } from "node:fs";
import { logger } from "../core/logger";

export type SoftwarePlatform = "vanilla" | "paper" | "fabric";

export interface UpdateCheck {
  platform: SoftwarePlatform;
  installedVersion: string | null;
  latestVersion: string | null;
  updateAvailable: boolean;
}

export interface InstallOptions {
  serverDirectory: string;
  /** Directory that keeps a copy of the jar being replaced. Must not be the server directory. */
  rollbackDirectory: string;
  /** Downloads the server jar for a version into the given destination path. */
  download: (version: string, destination: string) => Promise<void>;
}

export interface InstallResult {
  success: boolean;
  message: string;
  installedVersion?: string;
  rollbackPath?: string;
}

interface ServiceLogger {
  info(message: string): void;
  warn(message: string): void;
}

const JAR_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const MINIMUM_JAR_BYTES = 1024 * 1024;
const VERSION_PATTERN = /^\d{1,3}(?:\.\d{1,3}){1,2}$/;

/** Stream a server jar to disk without holding it in memory. Used for both install paths. */
export async function downloadToFile(url: string, destination: string, timeoutMs = 180_000): Promise<void> {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok || !response.body) throw new Error(`Download failed with HTTP ${response.status}.`);
  await pipeline(Readable.fromWeb(response.body as never), createWriteStream(destination));
}

class InstallError extends Error {}

/**
 * Installs a Minecraft server jar by staging and verifying it first.
 *
 * A failed install must always leave the previous `server.jar` intact: the download is
 * verified in place, the old jar is copied to the rollback directory, and the swap is two
 * renames that are undone on any error. Worlds, config and the running server are never
 * touched here; the caller decides when the server is allowed to be stopped.
 */
export class SoftwareService {
  constructor(
    private readonly versions: { getLatestVersion(platform: SoftwarePlatform): Promise<string | null> },
    private readonly log: ServiceLogger = logger
  ) {}

  public async checkUpdate(platform: string | null, installedVersion: string | null): Promise<UpdateCheck> {
    const known = platform === "paper" || platform === "fabric" || platform === "vanilla" ? platform : null;
    if (!known) {
      return { platform: "vanilla", installedVersion, latestVersion: null, updateAvailable: false };
    }

    let latestVersion: string | null = null;
    try {
      latestVersion = await this.versions.getLatestVersion(known);
    } catch (error) {
      this.log.warn(`SoftwareService: could not resolve the newest ${known} release: ${error instanceof Error ? error.message : String(error)}`);
    }

    return {
      platform: known,
      installedVersion,
      latestVersion,
      updateAvailable: Boolean(latestVersion && installedVersion && latestVersion !== installedVersion)
    };
  }

  public async install(targetVersion: string, options: InstallOptions): Promise<InstallResult> {
    const version = typeof targetVersion === "string" ? targetVersion.trim() : "";
    // Validate before any filesystem or network work so a bad value cannot address a path.
    if (!VERSION_PATTERN.test(version)) {
      return { success: false, message: `Invalid Minecraft server version: ${JSON.stringify(targetVersion)}.` };
    }

    const serverDirectory = options.serverDirectory;
    const jarPath = path.join(serverDirectory, "server.jar");
    const downloadPath = path.join(serverDirectory, "server.jar.download");
    const swapPath = path.join(serverDirectory, "server.jar.rollback");

    try {
      await fs.mkdir(serverDirectory, { recursive: true });
      await fs.rm(downloadPath, { force: true });

      try {
        await options.download(version, downloadPath);
      } catch (error) {
        throw new InstallError(`Downloading Minecraft ${version} failed: ${error instanceof Error ? error.message : String(error)}`);
      }

      const downloaded = await fs.stat(downloadPath).catch(() => null);
      if (!downloaded?.isFile()) throw new InstallError("The download did not produce a file.");
      if (downloaded.size < MINIMUM_JAR_BYTES) {
        throw new InstallError(`The downloaded file is only ${downloaded.size} bytes, which cannot be a server jar.`);
      }
      const header = await this.readHeader(downloadPath);
      if (!header.equals(JAR_MAGIC)) throw new InstallError("The downloaded file is not a jar archive.");

      let rollbackPath: string | undefined;
      const previous = await fs.stat(jarPath).catch(() => null);
      if (previous?.isFile()) {
        await fs.mkdir(options.rollbackDirectory, { recursive: true });
        rollbackPath = path.join(options.rollbackDirectory, `server.jar.${previous.size}.${Date.now()}.bak`);
        await fs.copyFile(jarPath, rollbackPath);
        const copy = await fs.stat(rollbackPath);
        if (copy.size !== previous.size) throw new InstallError("Could not keep a complete copy of the current server jar.");
        await fs.rename(jarPath, swapPath);
      } else if (previous) {
        throw new InstallError(`${jarPath} exists but is not a file.`);
      }

      await fs.rename(downloadPath, jarPath);
      const installed = await fs.stat(jarPath);
      if (installed.size !== downloaded.size) {
        throw new InstallError("The installed jar does not match the size of the verified download.");
      }

      await fs.rm(swapPath, { force: true });
      this.log.info(`SoftwareService: installed Minecraft ${version} in ${serverDirectory}.`);
      return {
        success: true,
        message: `Installed Minecraft ${version}.`,
        installedVersion: version,
        rollbackPath
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.restorePreviousJar(jarPath, swapPath);
      await fs.rm(downloadPath, { force: true }).catch(() => undefined);
      this.log.warn(`SoftwareService: install of ${version} failed: ${message}`);
      return { success: false, message };
    }
  }

  private async readHeader(filePath: string): Promise<Buffer> {
    const handle = await fs.open(filePath, "r");
    try {
      const header = Buffer.alloc(4);
      await handle.read(header, 0, 4, 0);
      return header;
    } finally {
      await handle.close();
    }
  }

  /** Undo an interrupted swap so `server.jar` is always either the old or the new jar. */
  private async restorePreviousJar(jarPath: string, swapPath: string): Promise<void> {
    try {
      const previous = await fs.stat(swapPath).catch(() => null);
      // Only a regular file is a jar we moved aside. Anything else must not cost us the
      // installed jar: deleting it first would leave the server with no software at all.
      if (!previous?.isFile()) return;
      await fs.rm(jarPath, { force: true });
      await fs.rename(swapPath, jarPath);
      this.log.warn("SoftwareService: restored the previous server jar after a failed install.");
    } catch (error) {
      this.log.warn(`SoftwareService: could not restore the previous jar: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
