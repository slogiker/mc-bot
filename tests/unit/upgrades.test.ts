import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as path from "node:path";
import * as fs from "node:fs/promises";
import { PlayerStatsService } from "../../src/minecraft/stats.service";
import { DatapackService } from "../../src/minecraft/datapack.service";
import { AdminApiServer } from "../../src/api/server";
import { RconService } from "../../src/minecraft/rcon.service";
import { MockServerManager } from "../../src/minecraft/mock-server.manager";
import { MinecraftService } from "../../src/minecraft/minecraft.service";
import { LogDispatcher } from "../../src/minecraft/log-dispatcher";

describe("System Upgrades: Player Stats, Datapack, and Admin REST API", () => {
  const testDir = path.join(process.cwd(), "tests", "scratch", "upgrades_test");
  let mockConfigService: any;
  let rconService: RconService;
  let serverManager: MockServerManager;
  let logDispatcher: LogDispatcher;
  let minecraftService: MinecraftService;
  let statsService: PlayerStatsService;
  let datapackService: DatapackService;
  let apiServer: AdminApiServer;

  beforeEach(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
    await fs.mkdir(testDir, { recursive: true });

    mockConfigService = {
      getBotConfig: vi.fn().mockReturnValue({
        server_directory: testDir,
        installed_version: "1.21.1",
        installed_platform: "paper"
      }),
      getUserConfig: vi.fn().mockReturnValue({
        java_ram_max: "4G",
        custom_ip: "mc.test.com"
      }),
      getWorldFolder: vi.fn().mockResolvedValue("world"),
      isOnlineMode: vi.fn().mockResolvedValue(false),
      isSimulationMode: vi.fn().mockReturnValue(false)
    };

    rconService = new RconService("127.0.0.1", 25575, () => "test-pass");
    vi.spyOn(rconService, "sendCommand").mockResolvedValue({
      success: true,
      response: "There are 1 of a max of 20 players online: Steve"
    });

    serverManager = new MockServerManager();
    logDispatcher = new LogDispatcher(path.join(testDir, "latest.log"));
    minecraftService = new MinecraftService(serverManager, rconService, logDispatcher, mockConfigService);

    statsService = new PlayerStatsService(mockConfigService, rconService, undefined, undefined, testDir);
    datapackService = new DatapackService(mockConfigService, testDir);
  });

  afterEach(async () => {
    if (apiServer) {
      await apiServer.stop();
    }
  });

  describe("PlayerStatsService", () => {
    it("generates deterministic RFC 4122 v3 offline UUID for Minecraft usernames", () => {
      // Known Minecraft offline UUID for "Steve" is "c06f8906-4c8a-3911-9c5e-97d5aab91790" (or similar standard MD5 v3)
      const uuid1 = statsService.generateOfflineUuid("Steve");
      const uuid2 = statsService.generateOfflineUuid("Steve");
      expect(uuid1).toBe(uuid2);
      expect(uuid1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-3[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    });

    it("reports live datapack counters separately from saved vanilla statistics", async () => {
      vi.mocked(rconService.sendCommand).mockImplementation(async (command) => ({
        success: true,
        response: command === "list" ? "Online: Steve"
          : command.endsWith("mcbot_kills") ? "Steve has 12 [Total kills]" : "No score"
      }));

      const stats = await statsService.getPlayerStats("Steve");
      expect(stats.rawStatsFound).toBe(false);
      expect(stats.mobKills).toBe(0);
      expect(stats.live).toEqual({
        source: "mc-bot-datapack", sampledAt: expect.any(String),
        deaths: null, totalKills: 12, playTimeTicks: null
      });
    });

    it("resolves UUID from server usercache.json when present", async () => {
      const usercache = [
        {
          name: "Steve",
          uuid: "11111111-2222-3333-4444-555555555555",
          expiresOn: "2026-12-31"
        }
      ];
      await fs.writeFile(path.join(testDir, "usercache.json"), JSON.stringify(usercache), "utf8");

      const uuid = await statsService.resolvePlayerUuid("Steve");
      expect(uuid).toBe("11111111-2222-3333-4444-555555555555");
    });

    it("parses native Minecraft world/stats JSON file correctly", async () => {
      const uuid = statsService.generateOfflineUuid("Alex");
      const worldDir = path.join(testDir, "world", "stats");
      await fs.mkdir(worldDir, { recursive: true });

      const sampleStats = {
        stats: {
          "minecraft:custom": {
            "minecraft:play_time": 144000, // 2 hours (72000 ticks/hr)
            "minecraft:deaths": 3,
            "minecraft:mob_kills": 25,
            "minecraft:player_kills": 1,
            "minecraft:damage_dealt": 1500,
            "minecraft:damage_taken": 800,
            "minecraft:jump": 120
          },
          "minecraft:mined": {
            "minecraft:stone": 64,
            "minecraft:iron_ore": 16,
            "minecraft:diamond_ore": 4
          }
        },
        DataVersion: 3953
      };

      await fs.writeFile(path.join(worldDir, `${uuid}.json`), JSON.stringify(sampleStats), "utf8");

      const stats = await statsService.getPlayerStats("Alex");
      expect(stats.username).toBe("Alex");
      expect(stats.uuid).toBe(uuid);
      expect(stats.playTimeHours).toBe(2);
      expect(stats.deaths).toBe(3);
      expect(stats.mobKills).toBe(25);
      expect(stats.playerKills).toBe(1);
      expect(stats.blocksMined).toBe(84); // 64 + 16 + 4
      expect(stats.damageDealt).toBe(150);
      expect(stats.damageTaken).toBe(80);
      expect(stats.jumps).toBe(120);
      expect(stats.rawStatsFound).toBe(true);
    });
  });

  describe("DatapackService", () => {
    it.each([["1.20.4", 26, "functions"], ["1.20.6", 41, "functions"], ["1.21.1", 48, "function"], ["1.21.8", 81, "function"]])(
      "uses pack_format %2$s and the %3$s folder layout for Minecraft %1$s",
      async (version, data, folder) => {
        mockConfigService.getBotConfig.mockReturnValue({ server_directory: testDir, installed_version: version });
        expect(await datapackService.ensureDatapackInstalled()).toBe(true);
        const datapackDir = path.join(testDir, "world", "datapacks", "mc-bot");
        expect(JSON.parse(await fs.readFile(path.join(datapackDir, "pack.mcmeta"), "utf8")).pack).toEqual({ pack_format: data, description: expect.any(String) });
        expect(await fs.readFile(path.join(datapackDir, "data", "minecraft", "tags", folder, "load.json"), "utf8")).toContain("mcbot:load");
        expect(await fs.readFile(path.join(datapackDir, "data", "mcbot", folder, "load.mcfunction"), "utf8")).toContain("scoreboard objectives add mcbot_deaths");
      }
    );

    it.each([["26.1", 101, 1], ["26.1.1", 101, 1], ["26.1.2", 101, 1], ["26.2", 107, 1], ["26.3", 121, 0], ["26.4", 129, 0], ["1.21.11", 94, 1]])(
      "writes the correct datapack format for Minecraft %s", async (version, major, minor) => {
        mockConfigService.getBotConfig.mockReturnValue({ server_directory: testDir, installed_version: version });
        expect(await datapackService.ensureDatapackInstalled()).toBe(true);
        const metadata = JSON.parse(await fs.readFile(path.join(testDir, "world", "datapacks", "mc-bot", "pack.mcmeta"), "utf8"));
        expect(metadata.pack).toMatchObject({ min_format: [major, minor], max_format: [major, minor] });
      }
    );
    it("provisions the mc-bot telemetry datapack structure into the world folder", async () => {
      const worldDir = path.join(testDir, "world");
      await fs.mkdir(worldDir, { recursive: true });

      const result = await datapackService.ensureDatapackInstalled();
      expect(result).toBe(true);

      const datapackDir = path.join(worldDir, "datapacks", "mc-bot");
      const mcmeta = await fs.readFile(path.join(datapackDir, "pack.mcmeta"), "utf8");
      expect(mcmeta).toContain("MC-Bot live statistics and telemetry helper");

      const loadTag = await fs.readFile(
        path.join(datapackDir, "data", "minecraft", "tags", "function", "load.json"),
        "utf8"
      );
      expect(loadTag).toContain("mcbot:load");

      const loadFunction = await fs.readFile(
        path.join(datapackDir, "data", "mcbot", "function", "load.mcfunction"),
        "utf8"
      );
      expect(loadFunction).toContain("scoreboard objectives add mcbot_deaths");
    });

    it("skips datapack writes when simulation mode is active", async () => {
      mockConfigService.isSimulationMode.mockReturnValue(true);

      const result = await datapackService.ensureDatapackInstalled();
      expect(result).toBe(true);

      const datapackDir = path.join(testDir, "world", "datapacks", "mc-bot");
      await expect(fs.access(datapackDir)).rejects.toThrow();
    });
  });

  describe("AdminApiServer", () => {
    const mockBackupService: any = {
      listBackups: vi.fn().mockResolvedValue([
        { filename: "backup_1.tar.zst", sizeBytes: 1024, type: "auto" }
      ]),
      createBackup: vi.fn().mockResolvedValue({ success: true, filename: "backup_manual.tar.zst" })
    };

    const mockLinkService: any = {
      getAllLinks: vi.fn().mockResolvedValue({
        "12345": { mc_username: "Steve", is_premium: true }
      })
    };

    it("serves GET /api/status with server state and metrics", async () => {
      apiServer = new AdminApiServer(
        {
          minecraftService,
          configService: mockConfigService,
          backupService: mockBackupService,
          linkService: mockLinkService,
          playerStatsService: statsService,
          rconService
        },
        { port: 3456, host: "127.0.0.1", apiKey: "test-operator-key" }
      );

      await apiServer.start();

      const res = await fetch("http://127.0.0.1:3456/api/status", {
        headers: { Authorization: "Bearer test-operator-key" }
      });
      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.status).toBe("offline");
      expect(data.installed_version).toBe("1.21.1");
      expect(data.ram_allocated).toBe("4G");
      expect(data.ip).toBe("mc.test.com");
    });

    it("enforces authentication when an API key is configured", async () => {
      apiServer = new AdminApiServer(
        {
          minecraftService,
          configService: mockConfigService,
          backupService: mockBackupService,
          linkService: mockLinkService,
          playerStatsService: statsService,
          rconService
        },
        { port: 3457, host: "127.0.0.1", apiKey: "secret_admin_token", telemetryReadKey: "read-only-key" }
      );

      await apiServer.start();

      const page = await fetch("http://127.0.0.1:3457/");
      expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
      const html = await page.text();
      expect(html).toContain("Minecraft server dashboard");
      expect(html).toMatch(/<form id="console-form">[\s\S]*?id="console-command"[\s\S]*?<\/form>/);
      expect(html).toContain('id="console-output"');
      expect(html).not.toContain("secret_admin_token");

      const blockedAction = await fetch("http://127.0.0.1:3457/api/server/start", { method: "POST" });
      expect(blockedAction.status).toBe(401);
      expect(await minecraftService.isRunning()).toBe(false);

      const reader = { Authorization: "Bearer read-only-key" };
      const telemetry = await fetch("http://127.0.0.1:3457/api/v1/telemetry/server", { headers: reader });
      expect(telemetry.status).toBe(200);
      expect(await telemetry.json()).toMatchObject({ state: "offline", uptimeSeconds: null });
      expect((await fetch("http://127.0.0.1:3457/api/settings", { headers: reader })).status).toBe(401);
      expect((await fetch("http://127.0.0.1:3457/api/players/Steve/inventory", { headers: reader })).status).toBe(401);
      expect((await fetch("http://127.0.0.1:3457/api/server/start", { method: "POST", headers: reader })).status).toBe(401);
      expect((await fetch("http://127.0.0.1:3457/api/rcon", { method: "POST", headers: reader, body: '{"command":"list"}' })).status).toBe(401);

      mockConfigService.updateUserConfig = vi.fn(async (update) => {
        update(mockConfigService.getUserConfig());
      });
      const set = (body: string) => fetch("http://127.0.0.1:3457/api/settings", {
        method: "PATCH",
        headers: { Authorization: "Bearer secret_admin_token", "Content-Type": "application/json" },
        body
      });
      expect((await set('{"backup_time":"25:00"}')).status).toBe(400);
      expect((await set('{"guild_id":"123"}')).status).toBe(400);
      expect((await set('null')).status).toBe(400);
      expect(mockConfigService.updateUserConfig).not.toHaveBeenCalled();
      const saved = await set('{"backup_time":"17:30"}');
      expect(saved.status).toBe(200);
      expect(await saved.json()).toMatchObject({ backup_time: "17:30" });

      // 1. Request without token -> 401 Unauthorized
      const unauthorizedRes = await fetch("http://127.0.0.1:3457/api/status");
      expect(unauthorizedRes.status).toBe(401);

      // 2. Request with valid Bearer token -> 200 OK
      const authorizedRes = await fetch("http://127.0.0.1:3457/api/status", {
        headers: { Authorization: "Bearer secret_admin_token" }
      });
      expect(authorizedRes.status).toBe(200);
      const data = await authorizedRes.json();
      expect(data.status).toBe("offline");
    });

    it("supports player stats and server controls via REST API", async () => {
      apiServer = new AdminApiServer(
        {
          minecraftService,
          configService: mockConfigService,
          backupService: mockBackupService,
          linkService: mockLinkService,
          playerStatsService: statsService,
          rconService
        },
        { port: 3458, host: "127.0.0.1", apiKey: "test-operator-key" }
      );

      await apiServer.start();

      const headers = { Authorization: "Bearer test-operator-key" };

      // 1. Player stats route
      const statsRes = await fetch("http://127.0.0.1:3458/api/players/Steve/stats", { headers });
      expect(statsRes.status).toBe(200);
      const statsData = await statsRes.json();
      expect(statsData.username).toBe("Steve");

      // 2. Server start action
      const startRes = await fetch("http://127.0.0.1:3458/api/server/start", {
        method: "POST",
        headers
      });
      expect(startRes.status).toBe(200);
      expect(await minecraftService.isRunning()).toBe(true);

      const consoleRequest = (command: string) => fetch("http://127.0.0.1:3458/api/rcon", {
        method: "POST", headers, body: JSON.stringify({ command })
      });
      vi.mocked(rconService.sendCommand).mockClear();
      expect((await consoleRequest("  ")).status).toBe(400);
      expect((await consoleRequest("x".repeat(513))).status).toBe(400);
      expect(rconService.sendCommand).not.toHaveBeenCalled();
      const commandResult = await consoleRequest("list");
      expect(commandResult.status).toBe(200);
      expect(await commandResult.json()).toMatchObject({ response: expect.stringContaining("Steve") });
      expect(rconService.sendCommand).toHaveBeenCalledExactlyOnceWith("list", { retry: false });

      // 3. Backups route
      const backupRes = await fetch("http://127.0.0.1:3458/api/backups", { headers });
      expect(backupRes.status).toBe(200);
      const backupData = await backupRes.json();
      expect(backupData.backups).toHaveLength(1);
    });
  });
});
