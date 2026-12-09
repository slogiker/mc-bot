import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as crypto from "node:crypto";
import { IConfigService } from "../config";
import { IRconService } from "./rcon.service";
import { MojangService } from "../integrations/mojang.service";
import { LinkService } from "../security/link.service";

import { readSavedInventory, SavedInventory } from "./player-inventory";

const datapackObjectives = {
  deaths: "mcbot_deaths",
  totalKills: "mcbot_kills",
  playTimeTicks: "mcbot_playtime"
} as const;

export interface LivePlayerStats {
  source: "mc-bot-datapack" | "configured-scoreboards";
  sampledAt: string;
  deaths: number | null;
  totalKills: number | null;
  playTimeTicks: number | null;
}

export interface PlayerStats {
  username: string;
  uuid: string;
  isOnline: boolean;
  playTimeHours: number;
  playTimeTicks: number;
  deaths: number;
  mobKills: number;
  playerKills: number;
  damageDealt: number;
  damageTaken: number;
  blocksMined: number;
  jumps: number;
  rawStatsFound: boolean;
  live: LivePlayerStats | null;
}

export interface UserCacheEntry {
  name: string;
  uuid: string;
  expiresOn?: string;
}

export class PlayerStatsService {
  constructor(
    private readonly configService: IConfigService,
    private readonly rconService: IRconService,
    private readonly mojangService?: MojangService,
    private readonly linkService?: LinkService,
    private readonly projectRoot: string = process.cwd()
  ) {}

  /**
   * Generates standard Minecraft offline-mode UUID (RFC 4122 v3 MD5 hash of "OfflinePlayer:<username>").
   */
  public generateOfflineUuid(username: string): string {
    const md5 = crypto.createHash("md5").update(`OfflinePlayer:${username}`, "utf8").digest();
    const byte6 = md5[6] ?? 0;
    const byte8 = md5[8] ?? 0;
    md5[6] = (byte6 & 0x0f) | 0x30;
    md5[8] = (byte8 & 0x3f) | 0x80;

    const hex = md5.toString("hex");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
  }

  /**
   * Formats a 32-character hex UUID into dashed canonical format.
   */
  public formatUuid(rawUuid: string): string {
    const clean = rawUuid.replace(/-/g, "").toLowerCase();
    if (clean.length !== 32) return rawUuid;
    return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20, 32)}`;
  }

  private getServerDir(): string {
    const botConfig = this.configService.getBotConfig();
    const serverDir = botConfig.server_directory || "./mc-server";
    return path.isAbsolute(serverDir) ? serverDir : path.join(this.projectRoot, serverDir);
  }

  /**
   * Resolves player UUID across server cache, account links, Mojang API, and offline fallback.
   */
  public async resolvePlayerUuid(username: string): Promise<string> {
    const serverDir = this.getServerDir();

    // 1. Check server usercache.json
    try {
      const usercachePath = path.join(serverDir, "usercache.json");
      const data = await fs.readFile(usercachePath, "utf8");
      const entries = JSON.parse(data) as UserCacheEntry[];
      const match = entries.find((e) => e.name.toLowerCase() === username.toLowerCase());
      if (match?.uuid) {
        return this.formatUuid(match.uuid);
      }
    } catch {
      // usercache.json might not exist yet
    }

    // 2. Check Discord to Minecraft account links
    if (this.linkService) {
      try {
        const link = await this.linkService.getLinkByMC(username);
        if (link && link.is_premium && this.mojangService) {
          // If marked premium, query Mojang
          const mojangUuid = await this.fetchMojangUuid(username);
          if (mojangUuid) return mojangUuid;
        }
      } catch {
        // Fall through
      }
    }

    // 3. Check online-mode in server.properties
    const isOnlineMode = await this.configService.isOnlineMode();
    if (isOnlineMode && this.mojangService) {
      const mojangUuid = await this.fetchMojangUuid(username);
      if (mojangUuid) return mojangUuid;
    }

    // 4. Default to offline UUID
    return this.generateOfflineUuid(username);
  }

  private async fetchMojangUuid(username: string): Promise<string | null> {
    try {
      const res = await fetch(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(username)}`, {
        headers: { "User-Agent": "mc-bot/4.0.0" }
      });
      if (res.ok) {
        const json = (await res.json()) as { id: string };
        if (json?.id) {
          return this.formatUuid(json.id);
        }
      }
    } catch {
      // Mojang lookup failed
    }
    return null;
  }

  public async getPlayerInventory(username: string): Promise<SavedInventory | null> {
    const uuid = await this.resolvePlayerUuid(username);
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(uuid)) {
      throw new Error("Invalid Minecraft UUID in server records.");
    }
    const server = this.getServerDir();
    const world = path.resolve(server, await this.configService.getWorldFolder());
    if (!world.startsWith(path.resolve(server) + path.sep)) {
      throw new Error("The configured world directory must be inside the Minecraft server directory.");
    }
    const file = `${uuid}.dat`;
    const current = await readSavedInventory(path.join(world, "players", "data", file));
    return current ?? readSavedInventory(path.join(world, "playerdata", file));
  }

  /**
   * Reads player statistics from world/stats/<uuid>.json and live scoreboards.
   */
  public async getPlayerStats(username: string): Promise<PlayerStats> {
    const uuid = await this.resolvePlayerUuid(username);
    const serverDir = this.getServerDir();
    const worldFolder = await this.configService.getWorldFolder();
    const world = path.resolve(serverDir, worldFolder);
    if (!world.startsWith(path.resolve(serverDir) + path.sep) ||
        !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(uuid)) {
      throw new Error("Invalid world path or Minecraft UUID in server records.");
    }
    const filename = `${uuid}.json`;
    const statsPath = path.join(world, "players", "stats", filename);

    let playTimeTicks = 0;
    let deaths = 0;
    let mobKills = 0;
    let playerKills = 0;
    let damageDealt = 0;
    let damageTaken = 0;
    let blocksMined = 0;
    let jumps = 0;
    let rawStatsFound = false;

    try {
      const raw = await fs.readFile(statsPath, "utf8").catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return fs.readFile(path.join(world, "stats", filename), "utf8");
        throw error;
      });
      const parsed = JSON.parse(raw);
      const custom = parsed?.stats?.["minecraft:custom"] || {};
      const mined = parsed?.stats?.["minecraft:mined"] || {};

      playTimeTicks = custom["minecraft:play_time"] || custom["minecraft:total_world_time"] || 0;
      deaths = custom["minecraft:deaths"] || 0;
      mobKills = custom["minecraft:mob_kills"] || 0;
      playerKills = custom["minecraft:player_kills"] || 0;
      damageDealt = Math.round((custom["minecraft:damage_dealt"] || 0) / 10);
      damageTaken = Math.round((custom["minecraft:damage_taken"] || 0) / 10);
      jumps = custom["minecraft:jump"] || 0;

      // Sum all mined block counts
      for (const count of Object.values(mined)) {
        if (typeof count === "number") {
          blocksMined += count;
        }
      }

      rawStatsFound = true;
    } catch {
      // No disk stats file for this player yet
    }

    // Check if player is currently online via RCON
    let isOnline = false;
    try {
      const listRes = await this.rconService.sendCommand("list");
      if (listRes.success && listRes.response) {
        // Response format: "There are X of Y players online: player1, player2"
        const parts = listRes.response.split(":");
        if (parts.length > 1) {
          const names = parts[1]!
            .split(",")
            .map((n) => n.trim().toLowerCase());
          isOnline = names.includes(username.toLowerCase());
        }
      }
    } catch {
      // RCON offline or not responding
    }

    const live = isOnline ? await this.collectDatapackStats(username) : null;

    // 20 ticks per second, 3600 seconds per hour = 72,000 ticks/hour
    const playTimeHours = parseFloat((playTimeTicks / 72000).toFixed(1));

    return {
      username,
      uuid,
      isOnline,
      playTimeHours,
      playTimeTicks,
      deaths,
      mobKills,
      playerKills,
      damageDealt,
      damageTaken,
      blocksMined,
      jumps,
      rawStatsFound,
      live
    };
  }

  async collectDatapackStats(username: string): Promise<LivePlayerStats | null> {
    if (!/^[A-Za-z0-9_]{1,16}$/.test(username)) return null;
    const sampledAt = new Date().toISOString();
    const configured = this.configService.getUserConfig().telemetry_objectives ?? {};
    const objectives = { ...datapackObjectives, ...configured };
    const [deaths, totalKills, playTimeTicks] = await Promise.all([
      this.queryScoreboard(username, objectives.deaths),
      this.queryScoreboard(username, objectives.totalKills),
      this.queryScoreboard(username, objectives.playTimeTicks)
    ]);
    if (deaths === null && totalKills === null && playTimeTicks === null) return null;
    const source = Object.keys(configured).length ? "configured-scoreboards" : "mc-bot-datapack";
    return { source, sampledAt, deaths, totalKills, playTimeTicks };
  }

  private async queryScoreboard(username: string, objective: string): Promise<number | null> {
    const res = await this.rconService.sendCommand(`scoreboard players get ${username} ${objective}`)
      .catch(() => null);
    if (!res) return null;
    if (res.success && res.response) {
      // Format: "username has X [objective]"
      const match = res.response.match(/\bhas\s+(-?\d+)\b/i);
      if (match && match[1]) {
        return parseInt(match[1], 10);
      }
    }
    return null;
  }
}
