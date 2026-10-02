import * as fs from "node:fs/promises";
import * as path from "node:path";
import { logger } from "../core/logger";

export interface MCLink {
  mc_username: string;
  is_premium: boolean;
  linked_at: string;
  last_verified: number | null;
  last_disconnect: number | null;
}

export interface MCLinkWithDiscordId extends MCLink {
  discord_id: string;
}

export const GRACE_SECONDS = 30 * 60; // 30 minutes: how long after /verify the player can rejoin freely
export const DISCONNECT_GRACE_SECONDS = 12 * 60 * 60; // 12 hours: how long after disconnecting the player can rejoin freely

export class LinkService {
  private inMemoryCache: Record<string, MCLink> | null = null;
  private writeMutex: Promise<void> = Promise.resolve();

  constructor(private readonly dataFile: string = path.join(process.cwd(), "data", "mc_links.json")) {}

  private async ensureInitialized(): Promise<void> {
    if (this.inMemoryCache !== null) {
      return;
    }

    try {
      const dir = path.dirname(this.dataFile);
      await fs.mkdir(dir, { recursive: true });
      const raw = await fs.readFile(this.dataFile, "utf8");
      this.inMemoryCache = JSON.parse(raw.trim() || "{}");
    } catch (err: any) {
      if (err.code === "ENOENT") {
        this.inMemoryCache = {};
        await this.persist();
      } else {
        logger.error(`LinkService: Error reading links file (${this.dataFile}):`, err);
        this.inMemoryCache = {};
      }
    }
  }

  private async persist(): Promise<void> {
    const run = async () => {
      try {
        const dir = path.dirname(this.dataFile);
        await fs.mkdir(dir, { recursive: true });
        const tempPath = `${this.dataFile}.tmp.${process.pid}.${Date.now()}`;
        const content = JSON.stringify(this.inMemoryCache ?? {}, null, 2);
        await fs.writeFile(tempPath, content, "utf8");
        await fs.rename(tempPath, this.dataFile);
      } catch (err) {
        logger.error("LinkService: Failed to atomically save mc_links.json:", err);
        throw err;
      }
    };

    this.writeMutex = this.writeMutex.then(run, run);
    return this.writeMutex;
  }

  public async getLinkByDiscord(discordId: string | number): Promise<MCLink | null> {
    await this.ensureInitialized();
    const id = String(discordId);
    return this.inMemoryCache?.[id] ? { ...this.inMemoryCache[id] } : null;
  }

  public async getLinkByMC(mcUsername: string): Promise<MCLinkWithDiscordId | null> {
    await this.ensureInitialized();
    const target = mcUsername.toLowerCase();
    for (const [discordId, entry] of Object.entries(this.inMemoryCache ?? {})) {
      if (entry.mc_username.toLowerCase() === target) {
        return {
          discord_id: discordId,
          ...entry
        };
      }
    }
    return null;
  }

  public async getAllLinks(): Promise<Record<string, MCLink>> {
    await this.ensureInitialized();
    return JSON.parse(JSON.stringify(this.inMemoryCache ?? {}));
  }

  public async linkAccount(discordId: string | number, mcUsername: string, isPremium: boolean): Promise<void> {
    await this.ensureInitialized();
    const id = String(discordId);
    const target = mcUsername.toLowerCase();

    // Prevent duplicate ownership of same MC username
    for (const [existingId, entry] of Object.entries(this.inMemoryCache ?? {})) {
      if (entry.mc_username.toLowerCase() === target && existingId !== id) {
        delete this.inMemoryCache![existingId];
      }
    }

    this.inMemoryCache![id] = {
      mc_username: mcUsername,
      is_premium: isPremium,
      linked_at: new Date().toISOString(),
      last_verified: null,
      last_disconnect: null
    };

    await this.persist();
  }

  public async unlinkAccount(discordId: string | number): Promise<boolean> {
    await this.ensureInitialized();
    const id = String(discordId);
    if (!this.inMemoryCache || !(id in this.inMemoryCache)) {
      return false;
    }
    delete this.inMemoryCache[id];
    await this.persist();
    return true;
  }

  public async recordVerified(mcUsername: string): Promise<void> {
    await this.ensureInitialized();
    const target = mcUsername.toLowerCase();
    for (const entry of Object.values(this.inMemoryCache ?? {})) {
      if (entry.mc_username.toLowerCase() === target) {
        entry.last_verified = Date.now() / 1000;
        await this.persist();
        return;
      }
    }
  }

  public async recordDisconnect(mcUsername: string): Promise<void> {
    await this.ensureInitialized();
    const target = mcUsername.toLowerCase();
    for (const entry of Object.values(this.inMemoryCache ?? {})) {
      if (entry.mc_username.toLowerCase() === target) {
        entry.last_disconnect = Date.now() / 1000;
        await this.persist();
        return;
      }
    }
  }

  public async grantEmergencyGrace(mcUsername: string): Promise<void> {
    await this.recordVerified(mcUsername);
  }

  public async isWithinGrace(mcUsername: string): Promise<boolean> {
    await this.ensureInitialized();
    const target = mcUsername.toLowerCase();
    const now = Date.now() / 1000;

    for (const entry of Object.values(this.inMemoryCache ?? {})) {
      if (entry.mc_username.toLowerCase() === target) {
        if (entry.last_verified !== null && (now - entry.last_verified) <= GRACE_SECONDS) {
          return true;
        }
        if (entry.last_disconnect !== null && (now - entry.last_disconnect) <= DISCONNECT_GRACE_SECONDS) {
          return true;
        }
        return false;
      }
    }
    return false;
  }
}
