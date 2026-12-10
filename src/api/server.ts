import * as http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { ZodError } from "zod";
import { dashboardSettings, readDashboardSettings } from "./dashboard-settings";
import { renderDashboard } from "./dashboard";
import { logger } from "../core/logger";
import { MinecraftService } from "../minecraft/minecraft.service";
import { IConfigService } from "../config";
import { BackupService } from "../backups/backup.service";
import { LinkService } from "../security/link.service";
import { PlayerStatsService } from "../minecraft/stats.service";
import { ChunkMapService, mapDimensions } from "../minecraft/chunk-map.service";
import { IRconService } from "../minecraft/rcon.service";
import { PlayitService } from "../integrations/playit.service";
import { VersionService } from "../integrations/version.service";
import { ModrinthService } from "../integrations/modrinth.service";

class RequestError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export interface AdminApiOptions {
  port?: number;
  apiKey?: string;
  telemetryReadKey?: string;
  host?: string;
}

export interface AdminApiServices {
  minecraftService: MinecraftService;
  configService: IConfigService;
  backupService: BackupService;
  linkService: LinkService;
  playerStatsService: PlayerStatsService;
  rconService: IRconService;
  playitService?: PlayitService;
  chunkMapService?: ChunkMapService;
  versionService?: VersionService;
  modrinthService?: ModrinthService;
}

export class AdminApiServer {
  private server: http.Server | null = null;
  private readonly port: number;
  private readonly apiKey?: string;
  private readonly telemetryReadKey?: string;
  private readonly host: string;

  constructor(
    private readonly services: AdminApiServices,
    options: AdminApiOptions = {}
  ) {
    this.port = options.port ?? (process.env.API_PORT ? parseInt(process.env.API_PORT, 10) : 3000);
    this.apiKey = (options.apiKey ?? process.env.ADMIN_API_KEY ?? process.env.DASHBOARD_TOKEN)?.trim();
    this.telemetryReadKey = (options.telemetryReadKey ?? process.env.TELEMETRY_READ_KEY)?.trim();
    this.host = options.host ?? (process.env.API_HOST || "127.0.0.1");
  }

  public async start(): Promise<void> {
    if (this.server) {
      return;
    }

    if (!this.apiKey) {
      throw new Error("Set ADMIN_API_KEY before enabling the admin API.");
    }

    return new Promise((resolve, reject) => {
      this.server = http.createServer(async (req, res) => {
        try {
          await this.handleRequest(req, res);
        } catch (error) {
          if (error instanceof RequestError) {
            this.sendJson(res, error.status, { error: error.message });
          } else {
            logger.error("AdminApiServer: Unhandled request error:", error);
            this.sendJson(res, 500, { error: "Internal server error" });
          }
        }
      });

      this.server.on("error", (err) => {
        logger.error(`AdminApiServer: Server error on ${this.host}:${this.port}:`, err);
        reject(err);
      });

      this.server.listen(this.port, this.host, () => {
        logger.info(`AdminApiServer: Listening on http://${this.host}:${this.port}`);
        resolve();
      });
    });
  }

  public async stop(): Promise<void> {
    if (!this.server) {
      return;
    }

    return new Promise((resolve) => {
      this.server?.close(() => {
        logger.info("AdminApiServer: Stopped cleanly.");
        this.server = null;
        resolve();
      });
    });
  }

  public getPort(): number {
    return this.port;
  }

  private setCorsHeaders(res: http.ServerResponse): void {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, PUT, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, x-api-key");
  }

  private sendJson(res: http.ServerResponse, statusCode: number, data: any): void {
    this.setCorsHeaders(res);
    res.statusCode = statusCode;
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify(data, null, 2));
  }

  private async parseBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      const parts: Buffer[] = [];
      let size = 0;
      const limit = 1024 * 1024;
      req.on("data", (chunk: Buffer) => {
        if (size > limit) return;
        size += chunk.length;
        if (size > limit) {
          parts.length = 0;
          reject(new RequestError(413, "Request body exceeds 1 MiB."));
          return;
        }
        parts.push(chunk);
      });
      req.on("end", () => {
        if (size > limit) return;
        const body = Buffer.concat(parts, size).toString("utf8").trim();
        if (!body) {
          resolve({});
          return;
        }
        try {
          const parsed: unknown = JSON.parse(body);
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            throw new RequestError(400, "The request body must be an object.");
          }
          resolve(parsed as Record<string, unknown>);
        } catch (error) {
          reject(error instanceof RequestError ? error : new RequestError(400, "Invalid JSON body."));
        }
      });
      req.on("error", reject);
    });
  }

  private isAuthorized(req: http.IncomingMessage, expected: string | undefined = this.apiKey): boolean {
    if (!expected) return false;
    const digest = (value: string) => createHash("sha256").update(value).digest();
    const expectedDigest = digest(expected);
    const candidates = [
      req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1],
      req.headers["x-api-key"]
    ];
    return candidates.some((key) => typeof key === "string" && timingSafeEqual(digest(key.trim()), expectedDigest));
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    this.setCorsHeaders(res);

    // Handle preflight
    if (req.method === "OPTIONS") {
      res.statusCode = 204;
      res.end();
      return;
    }

    const parsedUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const pathname = parsedUrl.pathname;

    if (req.method === "GET" && pathname === "/") {
      const nonce = randomBytes(18).toString("base64");
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": [
          "default-src 'none'", "connect-src 'self'", "frame-ancestors 'none'",
          "base-uri 'none'", "form-action 'none'", `script-src 'nonce-${nonce}'`,
          `style-src 'nonce-${nonce}'`
        ].join("; ")
      });
      res.end(renderDashboard(nonce));
      return;
    }

    if (req.method === "GET" && pathname === "/dashboard.js") {
      const script = await fs.readFile(path.join(__dirname, "../../dist/api/dashboard-client.js"));
      res.writeHead(200, {
        "Content-Type": "text/javascript; charset=utf-8",
        "Cache-Control": "no-cache",
        "X-Content-Type-Options": "nosniff"
      });
      res.end(script);
      return;
    }

    const telemetryPlayer = pathname.match(/^\/api\/v1\/telemetry\/players\/([A-Za-z0-9_]{1,16})$/);
    if (req.method === "GET" && (pathname === "/api/v1/telemetry/server" || telemetryPlayer)) {
      const authorized = this.isAuthorized(req) ||
        Boolean(this.telemetryReadKey && this.isAuthorized(req, this.telemetryReadKey));
      if (!authorized) {
        this.sendJson(res, 401, { error: "Unauthorized: Invalid or missing API key" });
        return;
      }

      if (telemetryPlayer) {
        const { username, isOnline, rawStatsFound, live, playTimeTicks, deaths, playerKills, mobKills, blocksMined, jumps } =
          await this.services.playerStatsService.getPlayerStats(telemetryPlayer[1]!);
        this.sendJson(res, 200, {
          username, isOnline, live,
          saved: rawStatsFound ? { playTimeTicks, deaths, playerKills, mobKills, blocksMined, jumps } : null
        });
      } else {
        const status = await this.services.minecraftService.getStatus();
        this.sendJson(res, 200, {
          sampledAt: new Date().toISOString(),
          state: status.isRunning ? "online" : "offline",
          uptimeSeconds: status.uptimeSeconds,
          rconAvailable: status.rconOnline
        });
      }
      return;
    }

    // Check authorization for all /api/ routes
    if (pathname.startsWith("/api/") && !this.isAuthorized(req)) {
      this.sendJson(res, 401, { error: "Unauthorized: Invalid or missing API key" });
      return;
    }

    if (req.method === "GET" && pathname === "/api/software/versions") {
      const { installed_platform, installed_version } = this.services.configService.getBotConfig();
      const platform = installed_platform || "unknown";
      const versions = platform === "paper" || platform === "fabric" || platform === "vanilla"
        ? await (this.services.versionService ?? new VersionService()).getAllVersions(platform) : [];
      this.sendJson(res, 200, { platform, installedVersion: installed_version || null, versions });
      return;
    }

    if (req.method === "GET" && pathname === "/api/software/mods") {
      const { installed_platform, installed_version } = this.services.configService.getBotConfig();
      const query = (parsedUrl.searchParams.get("q") ?? "").trim();
      if (query.length > 100) throw new RequestError(400, "Search query is too long");
      if (!query || !installed_version || (installed_platform !== "fabric" && installed_platform !== "paper")) {
        this.sendJson(res, 200, { projects: [] });
        return;
      }
      const service = this.services.modrinthService ?? new ModrinthService();
      const hits = await service.search(query, 10, installed_platform);
      const loaders = installed_platform === "paper" ? ["paper", "spigot", "bukkit"] : ["fabric"];
      const results = await Promise.all(hits.slice(0, 10).map(async (hit) => {
        if (hit.projectType !== "mod" || !hit.slug || !hit.title || typeof hit.description !== "string") return null;
        for (const loader of loaders) {
          const versions = await service.getVersions(hit.slug, installed_version, loader);
          const compatible = versions.find((version) => version.projectId && version.gameVersions.includes(installed_version) && version.loaders.includes(loader));
          if (compatible) return { id: compatible.projectId, title: hit.title, description: hit.description, slug: hit.slug };
        }
        return null;
      }));
      this.sendJson(res, 200, { projects: results.filter((project) => project !== null) });
      return;
    }

    if (pathname === "/api/settings" && req.method === "GET") {
      this.sendJson(res, 200, readDashboardSettings(this.services.configService.getUserConfig()));
      return;
    }
    if (pathname === "/api/settings" && req.method === "PATCH") {
      try {
        const input = dashboardSettings.partial().parse(await this.parseBody(req));
        await this.services.configService.updateUserConfig((draft) => Object.assign(draft, input));
        this.sendJson(res, 200, readDashboardSettings(this.services.configService.getUserConfig()));
      } catch (error) {
        if (!(error instanceof ZodError)) throw error;
        this.sendJson(res, 400, { error: error.issues.map((issue) => issue.message).join(" ") });
      }
      return;
    }

    // Route: GET /api/status
    if (req.method === "GET" && pathname === "/api/status") {
      const isOnline = await this.services.minecraftService.isRunning();
      const botConfig = this.services.configService.getBotConfig();
      const userConfig = this.services.configService.getUserConfig();

      let ip = userConfig.custom_ip;
      if (!ip && this.services.playitService) {
        const tunnel = await this.services.playitService.getTunnelAddress();
        if (tunnel) ip = `${tunnel.ip}:${tunnel.port}`;
      }

      let activePlayers: string[] = [];
      if (isOnline) {
        try {
          const listRes = await this.services.rconService.sendCommand("list");
          if (listRes.success && listRes.response.includes(":")) {
            activePlayers = listRes.response
              .split(":")[1]!
              .split(",")
              .map((p) => p.trim())
              .filter(Boolean);
          }
        } catch {
          // RCON error
        }
      }

      this.sendJson(res, 200, {
        status: isOnline ? "online" : "offline",
        installed_version: botConfig.installed_version || "not_installed",
        installed_platform: botConfig.installed_platform || "vanilla",
        ram_allocated: userConfig.java_ram_max || "4G",
        ip: ip || null,
        active_players: activePlayers,
        player_count: activePlayers.length
      });
      return;
    }

    // Route: POST /api/server/:action (start, stop, restart, kill)
    const serverActionMatch = pathname.match(/^\/api\/server\/(start|stop|restart|kill)$/);
    if (req.method === "POST" && serverActionMatch) {
      const action = serverActionMatch[1]!;
      let result;

      switch (action) {
        case "start":
          result = await this.services.minecraftService.start();
          break;
        case "stop":
          result = await this.services.minecraftService.stop();
          break;
        case "restart":
          result = await this.services.minecraftService.restart();
          break;
        case "kill":
          result = await this.services.minecraftService.emergencyStop();
          break;
      }

      this.sendJson(res, result?.success ? 200 : 400, result);
      return;
    }

    // Route: GET /api/players/:username/stats
    const playerStatsMatch = pathname.match(/^\/api\/players\/([A-Za-z0-9_]{1,16})\/stats$/);
    if (req.method === "GET" && playerStatsMatch) {
      const username = playerStatsMatch[1]!;
      const stats = await this.services.playerStatsService.getPlayerStats(username);
      this.sendJson(res, 200, stats);
      return;
    }

    const inventoryMatch = pathname.match(/^\/api\/players\/([A-Za-z0-9_]{1,16})\/inventory$/);
    if (req.method === "GET" && inventoryMatch) {
      const inventory = await this.services.playerStatsService.getPlayerInventory(inventoryMatch[1]!);
      if (!inventory) {
        this.sendJson(res, 404, { error: "No saved player inventory is available." });
        return;
      }
      this.sendJson(res, 200, inventory);
      return;
    }

    if (req.method === "GET" && pathname === "/api/world/region") {
      const params = parsedUrl.searchParams;
      const dimension = mapDimensions.find((value) => value === params.get("dimension"));
      const x = params.get("x") ?? "";
      const z = params.get("z") ?? "";
      if (!dimension || !/^-?\d{1,5}$/.test(x) || !/^-?\d{1,5}$/.test(z)) {
        this.sendJson(res, 400, { error: "Provide a dimension and integer X and Z region coordinates." });
        return;
      }
      if (!this.services.chunkMapService) {
        this.sendJson(res, 503, { error: "World map is unavailable." });
        return;
      }

      const regionX = Number(x);
      const regionZ = Number(z);
      const saved = await this.services.chunkMapService.readRegion(dimension, regionX, regionZ);
      this.sendJson(res, 200, { dimension, regionX, regionZ, saved });
      return;
    }

    // Route: GET /api/backups
    if (req.method === "GET" && pathname === "/api/backups") {
      const backups = await this.services.backupService.listBackups();
      this.sendJson(res, 200, { backups });
      return;
    }

    // Route: POST /api/backups
    if (req.method === "POST" && pathname === "/api/backups") {
      const body = await this.parseBody(req);
      const name = typeof body.name === "string" ? body.name : undefined;
      const result = await this.services.backupService.createBackup(name);
      this.sendJson(res, result.success ? 200 : 500, result);
      return;
    }

    // Route: GET /api/links
    if (req.method === "GET" && pathname === "/api/links") {
      const links = await this.services.linkService.getAllLinks();
      this.sendJson(res, 200, { links });
      return;
    }

    // Route: POST /api/rcon
    if (req.method === "POST" && pathname === "/api/rcon") {
      const body = await this.parseBody(req);
      const command = typeof body.command === "string" ? body.command.trim() : "";
      if (!command || command.length > 512 || /[\x00-\x1f\x7f]/.test(command)) {
        this.sendJson(res, 400, { error: "Provide a single Minecraft command of up to 512 characters." });
        return;
      }
      const isOnline = await this.services.minecraftService.isRunning();
      if (!isOnline) {
        this.sendJson(res, 400, { error: "Server is offline. Cannot execute RCON command." });
        return;
      }
      // A timeout can mean the server applied the command without returning a reply.
      const rconResult = await this.services.rconService.sendCommand(command, { retry: false });
      this.sendJson(res, rconResult.success ? 200 : 500, rconResult);
      return;
    }

    // 404 Not Found
    this.sendJson(res, 404, { error: `Route not found: ${req.method} ${pathname}` });
  }
}
