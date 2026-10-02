import * as http from "node:http";
import { logger } from "../core/logger";
import { MinecraftService } from "../minecraft/minecraft.service";
import { IConfigService } from "../config";
import { BackupService } from "../backups/backup.service";
import { LinkService } from "../security/link.service";
import { PlayerStatsService } from "../minecraft/stats.service";
import { IRconService } from "../minecraft/rcon.service";
import { PlayitService } from "../integrations/playit.service";

export interface AdminApiOptions {
  port?: number;
  apiKey?: string;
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
}

export class AdminApiServer {
  private server: http.Server | null = null;
  private readonly port: number;
  private readonly apiKey?: string;
  private readonly host: string;

  constructor(
    private readonly services: AdminApiServices,
    options: AdminApiOptions = {}
  ) {
    this.port = options.port ?? (process.env.API_PORT ? parseInt(process.env.API_PORT, 10) : 3000);
    this.apiKey = options.apiKey ?? process.env.ADMIN_API_KEY ?? process.env.DASHBOARD_TOKEN;
    this.host = options.host ?? (process.env.API_HOST || "0.0.0.0");
  }

  public async start(): Promise<void> {
    if (this.server) {
      return;
    }

    return new Promise((resolve, reject) => {
      this.server = http.createServer(async (req, res) => {
        try {
          await this.handleRequest(req, res);
        } catch (err: any) {
          logger.error("AdminApiServer: Unhandled request error:", err);
          this.sendJson(res, 500, { error: "Internal server error" });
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
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, x-api-key");
  }

  private sendJson(res: http.ServerResponse, statusCode: number, data: any): void {
    this.setCorsHeaders(res);
    res.statusCode = statusCode;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(data, null, 2));
  }

  private async parseBody(req: http.IncomingMessage): Promise<any> {
    return new Promise((resolve, reject) => {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
        if (body.length > 1024 * 1024) {
          // Limit payload to 1MB
          reject(new Error("Payload too large"));
        }
      });
      req.on("end", () => {
        if (!body.trim()) {
          resolve({});
          return;
        }
        try {
          resolve(JSON.parse(body));
        } catch (err) {
          reject(new Error("Invalid JSON body"));
        }
      });
      req.on("error", (err) => reject(err));
    });
  }

  private isAuthorized(req: http.IncomingMessage): boolean {
    if (!this.apiKey) {
      // If no API key configured, allow requests (e.g. internal network/dev)
      return true;
    }

    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      const token = authHeader.slice(7).trim();
      if (token === this.apiKey) return true;
    }

    const xApiKey = req.headers["x-api-key"];
    if (typeof xApiKey === "string" && xApiKey.trim() === this.apiKey) {
      return true;
    }

    return false;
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

    // Check authorization for all /api/ routes
    if (pathname.startsWith("/api/") && !this.isAuthorized(req)) {
      this.sendJson(res, 401, { error: "Unauthorized: Invalid or missing API key" });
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
    const playerStatsMatch = pathname.match(/^\/api\/players\/([^/]+)\/stats$/);
    if (req.method === "GET" && playerStatsMatch) {
      const username = decodeURIComponent(playerStatsMatch[1]!);
      const stats = await this.services.playerStatsService.getPlayerStats(username);
      this.sendJson(res, 200, stats);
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
      if (!body.command || typeof body.command !== "string") {
        this.sendJson(res, 400, { error: "Missing 'command' string in request body" });
        return;
      }
      const isOnline = await this.services.minecraftService.isRunning();
      if (!isOnline) {
        this.sendJson(res, 400, { error: "Server is offline. Cannot execute RCON command." });
        return;
      }
      const rconResult = await this.services.rconService.sendCommand(body.command);
      this.sendJson(res, rconResult.success ? 200 : 500, rconResult);
      return;
    }

    // 404 Not Found
    this.sendJson(res, 404, { error: `Route not found: ${req.method} ${pathname}` });
  }
}
