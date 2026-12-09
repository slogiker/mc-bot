import type { ChatInputCommandInteraction } from "discord.js";
import { createSetupCommands } from "../../src/discord/commands/setup.commands";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "fs/promises";
import path from "path";
import os from "os";
import { MojangService } from "../../src/integrations/mojang.service";
import { ModrinthService } from "../../src/integrations/modrinth.service";
import { PlayitService } from "../../src/integrations/playit.service";
import { VersionService } from "../../src/integrations/version.service";
import { JreService } from "../../src/integrations/jre.service";
import { InstallerService } from "../../src/integrations/installer.service";
import { ConfigService } from "../../src/config/config.service";

describe("Phase 6: External Integrations", () => {
  let tempDir: string;
  let configService: ConfigService;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "mc-bot-integrations-test-"));
    configService = new ConfigService(tempDir);
    await configService.init(true);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  describe("MojangService", () => {
    it("verifies premium account when Mojang API returns 200 with id", async () => {
      const mojang = new MojangService("https://mock-mojang.com");
      vi.spyOn(global, "fetch").mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "uuid-1234", name: "Notch" }), { status: 200 })
      );

      const isPremium = await mojang.verifyPremiumAccount("Notch");
      expect(isPremium).toBe(true);
    });

    it("returns false for non-premium accounts (404 status)", async () => {
      const mojang = new MojangService("https://mock-mojang.com");
      vi.spyOn(global, "fetch").mockResolvedValueOnce(new Response("", { status: 404 }));

      const isPremium = await mojang.verifyPremiumAccount("CrackedPlayer");
      expect(isPremium).toBe(false);
    });

    it("fails closed (returns false) on API timeout or network failure", async () => {
      const mojang = new MojangService("https://mock-mojang.com");
      vi.spyOn(global, "fetch").mockRejectedValueOnce(new Error("Network timeout"));

      const isPremium = await mojang.verifyPremiumAccount("AnyPlayer", 50);
      expect(isPremium).toBe(false);
    });

    it("fails closed on malformed response body", async () => {
      const mojang = new MojangService("https://mock-mojang.com");
      vi.spyOn(global, "fetch").mockResolvedValueOnce(
        new Response("not a json string", { status: 200 })
      );

      const isPremium = await mojang.verifyPremiumAccount("AnyPlayer");
      expect(isPremium).toBe(false);
    });
  });

  describe("ModrinthService", () => {
    it("searches projects and returns mapped hits", async () => {
      const modrinth = new ModrinthService("https://mock-modrinth.com/v2");
      const mockHits = [
        {
          slug: "lithium",
          title: "Lithium",
          description: "Optimization mod",
          downloads: 1000000,
          project_type: "mod",
        },
      ];

      vi.spyOn(global, "fetch").mockResolvedValueOnce(
        new Response(JSON.stringify({ hits: mockHits }), { status: 200 })
      );

      const results = await modrinth.search("lithium", 5, "fabric");
      expect(results.length).toBe(1);
      expect(results[0]?.slug).toBe("lithium");
      expect(results[0]?.title).toBe("Lithium");
    });

    it("retrieves project versions with game version filters", async () => {
      const modrinth = new ModrinthService("https://mock-modrinth.com/v2");
      const mockVersions = [
        {
          id: "ver-1",
          project_id: "lithium",
          version_number: "0.11.2",
          game_versions: ["1.20.4"],
          loaders: ["fabric"],
          files: [{ url: "https://cdn.modrinth.com/file.jar", filename: "lithium.jar", primary: true, size: 50000 }],
        },
      ];

      vi.spyOn(global, "fetch").mockResolvedValueOnce(
        new Response(JSON.stringify(mockVersions), { status: 200 })
      );

      const versions = await modrinth.getVersions("lithium", "1.20.4", "fabric");
      expect(versions.length).toBe(1);
      expect(versions[0]?.versionNumber).toBe("0.11.2");
      expect(versions[0]?.files[0]?.filename).toBe("lithium.jar");
    });

    it("downloads mod files to destination path", async () => {
      const modrinth = new ModrinthService();
      const mockFileContent = Buffer.from("mock_jar_bytes");

      vi.spyOn(global, "fetch").mockResolvedValueOnce(
        new Response(mockFileContent, { status: 200 })
      );

      const dest = path.join(tempDir, "mods", "test.jar");
      await modrinth.downloadFile("https://example.com/test.jar", dest);

      const downloaded = await fs.readFile(dest);
      expect(downloaded.toString()).toBe("mock_jar_bytes");
    });
  });

  describe("PlayitService", () => {
    it("fetches and caches playit tunnel address", async () => {
      const playit = new PlayitService("https://mock-playit.gg", async () => "secret_key_123");
      const mockTunnels = [
        {
          id: "tun-1",
          tunnel_type: "minecraft-java",
          display_address: "play.example.com:25565",
        },
      ];

      vi.spyOn(global, "fetch").mockResolvedValueOnce(
        Response.json({ data: { tunnels: mockTunnels } })
      );

      const firstCall = await playit.fetchAddress();
      expect(firstCall.address).toBe("play.example.com:25565");
      expect(firstCall.isCached).toBe(false);
      expect(fetch).toHaveBeenLastCalledWith("https://mock-playit.gg/v1/agents/rundata",
        expect.objectContaining({ method: "POST", body: "{}" }));

      // Second call uses 2-hour TTL in-memory cache without hitting fetch again
      const secondCall = await playit.fetchAddress();
      expect(secondCall.address).toBe("play.example.com:25565");
      expect(secondCall.isCached).toBe(true);
    });

    it("returns helpful error when secret key is missing", async () => {
      const playit = new PlayitService("https://mock-playit.gg", async () => null);
      const res = await playit.fetchAddress();

      expect(res.address).toBeNull();
      expect(res.error).toContain("secret key is missing");
    });

    it("handles 401 Unauthorized authentication failure", async () => {
      const playit = new PlayitService("https://mock-playit.gg", async () => "invalid_key");
      vi.spyOn(global, "fetch").mockResolvedValueOnce(new Response("", { status: 401 }));

      const res = await playit.fetchAddress();
      expect(res.address).toBeNull();
      expect(res.error).toContain("401 Unauthorized");
    });
  });

  describe("VersionService", () => {
    it("fetches and caches release versions with fallbacks on failure", async () => {
      const versions = new VersionService();

      // Mock vanilla manifest
      vi.spyOn(global, "fetch").mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            versions: [
              { id: "1.21.4", type: "release" },
              { id: "1.21.3", type: "release" },
              { id: "24w40a", type: "snapshot" },
            ],
          }),
          { status: 200 }
        )
      );

      const list = await versions.getVersions("vanilla", 2);
      expect(list).toEqual(["1.21.4", "1.21.3"]);

      // Fallback works when fetch fails
      vi.spyOn(global, "fetch").mockRejectedValueOnce(new Error("Network down"));
      const fallbackList = await versions.getAllVersions("fabric", true);
      expect(fallbackList.length).toBeGreaterThan(0);
      expect(fallbackList[0]).toBe("1.21.4");
    });
  });

  it("uses compatible stable Fabric metadata for the server launcher", async () => {
    const versions = new VersionService();
    const fetchMock = vi.spyOn(global, "fetch")
      .mockResolvedValueOnce(Response.json([
        { version: "26.5-snapshot-1", stable: false }, { version: "26.4", stable: true }
      ]))
      .mockResolvedValueOnce(Response.json([
        { loader: { version: "0.21.0", stable: false } },
        { loader: { version: "0.20.1", stable: true } }
      ]))
      .mockResolvedValueOnce(Response.json([{ version: "1.1.2", stable: true }]));
    expect(await versions.getVersions("fabric", 1)).toEqual(["26.4"]);
    expect(await versions.getDownloadUrl("fabric", "26.4"))
      .toBe("https://meta.fabricmc.net/v2/versions/loader/26.4/0.20.1/1.1.2/server/jar");
    expect(fetchMock).toHaveBeenNthCalledWith(2, "https://meta.fabricmc.net/v2/versions/loader/26.4", expect.any(Object));
  });

  describe("JreService", () => {
    it("maps Minecraft versions to required Java LTS versions", () => {
      const jre = new JreService();
      expect(jre.getRequiredJavaVersion("26.4")).toBe(25);
      expect(jre.getRequiredJavaVersion("1.21.4")).toBe(21);
      expect(jre.getRequiredJavaVersion("1.20.6")).toBe(21);
      expect(jre.getRequiredJavaVersion("1.20.4")).toBe(17);
      expect(jre.getRequiredJavaVersion("1.18.2")).toBe(17);
      expect(jre.getRequiredJavaVersion("1.17.1")).toBe(16);
      expect(jre.getRequiredJavaVersion("1.16.5")).toBe(8);
      expect(jre.getRequiredJavaVersion("1.12.2")).toBe(8);
      expect(jre.getRequiredJavaVersion(null)).toBe(21);
    });
  });

  it("installs Paper through /setup and saves the chosen settings", async () => {
    const paperJarUrl = "https://fill-data.papermc.io/paper.jar";
    const fetchMock = vi.spyOn(global, "fetch")
      .mockResolvedValueOnce(Response.json([
        { channel: "BETA", downloads: { "server:default": { url: "https://example.test/beta.jar" } } },
        { channel: "STABLE", downloads: { "server:default": { url: paperJarUrl } } }
      ]))
      .mockResolvedValueOnce(new Response("test Jar"));

    const [setup] = createSetupCommands(
      configService,
      new InstallerService(configService, tempDir),
      new VersionService()
    );
    const options = { version: "1.21.4", difficulty: "hard", seed: "test-seed", ram: 6, whitelist: false };
    const getOption = (key: keyof typeof options) => options[key] ?? null;
    const interaction = {
      guild: {},
      options: {
        getSubcommand: () => "install",
        getString: getOption,
        getInteger: getOption,
        getBoolean: getOption
      },
      deferReply: vi.fn(),
      editReply: vi.fn()
    };

    await setup!.execute(interaction as unknown as ChatInputCommandInteraction);

    expect(fetchMock).toHaveBeenNthCalledWith(2, paperJarUrl);
    expect(interaction.editReply).toHaveBeenLastCalledWith("Installed paper 1.21.4. Use /start when you are ready.");
    expect(configService.getBotConfig().installed_version).toBe("1.21.4");
    expect(configService.getUserConfig().java_ram_max).toBe("6G");
    const props = await fs.readFile(path.join(tempDir, "mc-server", "server.properties"), "utf-8");
    expect(props).toContain("difficulty=hard");
    expect(props).toContain("level-seed=test-seed");
    expect(props).toContain("white-list=false");
  });

  describe("InstallerService", () => {
    it("accepts EULA and writes eula.txt", async () => {
      const installer = new InstallerService(configService, tempDir);
      await installer.acceptEula();

      const eulaContent = await fs.readFile(
        path.join(tempDir, "mc-server", "eula.txt"),
        "utf-8"
      );
      expect(eulaContent).toContain("eula=true");
    });

    it("configures server.properties with RCON enabled", async () => {
      const installer = new InstallerService(configService, tempDir);
      await installer.configureServerProperties({
        platform: "paper",
        version: "1.21.4",
        difficulty: "hard",
        seed: "12345678",
        maxPlayers: 20,
        onlineMode: false,
      });

      const props = await fs.readFile(
        path.join(tempDir, "mc-server", "server.properties"),
        "utf-8"
      );
      expect(props).toContain("enable-rcon=true");
      expect(props).toContain("rcon.port=25575");
      expect(props).toContain("difficulty=hard");
      expect(props).toContain("level-seed=12345678");
      expect(props).toContain("max-players=20");
      expect(props).toContain("online-mode=false");
    });

    it("generates deterministic offline-mode UUIDs matching Minecraft specifications", () => {
      const installer = new InstallerService(configService, tempDir);
      const uuid1 = installer.generateOfflineUuid("PlayerOne");
      const uuid2 = installer.generateOfflineUuid("PlayerOne");
      const uuidDiff = installer.generateOfflineUuid("PlayerTwo");

      expect(uuid1).toBe(uuid2); // deterministic
      expect(uuid1).not.toBe(uuidDiff);
      expect(uuid1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-3[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i); // Version 3 UUID
    });
  });
});
