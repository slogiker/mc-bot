import { BotDatabase, linkRecordsSchema } from "../storage/bot-database";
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

  constructor(
    private readonly dataFile = path.join(process.cwd(), "data", "mc_links.json"),
    private readonly database?: BotDatabase
  ) {}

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

  private async readLinks(): Promise<Record<string, MCLink>> {
    if (this.database) return this.database.get("mc_links", linkRecordsSchema);
    await this.ensureInitialized();
    return this.inMemoryCache ?? {};
  }

  private async mutateLinks<T>(edit: (links: Record<string, MCLink>) => T): Promise<T> {
    if (this.database) {
      let result: T;
      this.database.update("mc_links", linkRecordsSchema, (links) => { result = edit(links); });
      return result!;
    }
    await this.ensureInitialized();
    const result = edit(this.inMemoryCache!);
    await this.persist();
    return result;
  }

  public async getLinkByDiscord(discordId: string | number): Promise<MCLink | null> {
    const entry = (await this.readLinks())[String(discordId)];
    return entry ? { ...entry } : null;
  }

  public async getLinkByMC(mcUsername: string): Promise<MCLinkWithDiscordId | null> {
    const target = mcUsername.toLowerCase();
    for (const [discordId, entry] of Object.entries(await this.readLinks())) {
      if (entry.mc_username.toLowerCase() === target) return { discord_id: discordId, ...entry };
    }
    return null;
  }

  public async getAllLinks(): Promise<Record<string, MCLink>> {
    return structuredClone(await this.readLinks());
  }

  public async linkAccount(discordId: string | number, mcUsername: string, isPremium: boolean): Promise<void> {
    const id = String(discordId);
    const target = mcUsername.toLowerCase();

    await this.mutateLinks((links) => {
      for (const [existingId, entry] of Object.entries(links)) {
        if (entry.mc_username.toLowerCase() === target && existingId !== id) {
          throw new Error("This Minecraft account is already linked.");
        }
      }
      links[id] = {
        mc_username: mcUsername,
        is_premium: isPremium,
        linked_at: new Date().toISOString(),
        last_verified: null,
        last_disconnect: null
      };
    });
  }

  public async unlinkAccount(discordId: string | number): Promise<boolean> {
    return this.mutateLinks((links) => {
      const id = String(discordId);
      if (!Object.hasOwn(links, id)) return false;
      delete links[id];
      return true;
    });
  }

  public async recordVerified(mcUsername: string): Promise<void> {
    await this.recordTime(mcUsername, "last_verified");
  }

  public async recordDisconnect(mcUsername: string): Promise<void> {
    await this.recordTime(mcUsername, "last_disconnect");
  }

  private async recordTime(mcUsername: string, field: "last_verified" | "last_disconnect"): Promise<void> {
    await this.mutateLinks((links) => {
      const target = mcUsername.toLowerCase();
      const entry = Object.values(links).find((link) => link.mc_username.toLowerCase() === target);
      if (entry) entry[field] = Date.now() / 1000;
    });
  }

  public async grantEmergencyGrace(mcUsername: string): Promise<void> {
    await this.recordVerified(mcUsername);
  }

  public async isWithinGrace(mcUsername: string): Promise<boolean> {
    const entry = await this.getLinkByMC(mcUsername);
    if (!entry) return false;
    const now = Date.now() / 1000;
    return (entry.last_verified !== null && now - entry.last_verified <= GRACE_SECONDS) ||
      (entry.last_disconnect !== null && now - entry.last_disconnect <= DISCONNECT_GRACE_SECONDS);
  }
}
