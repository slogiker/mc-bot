import { describe, it, expect, vi, beforeEach } from "vitest";
import { PermissionManager } from "../../src/discord/permissions";
import { ControlPanelComponent } from "../../src/discord/components/control-panel";
import { createControlCommands } from "../../src/discord/commands/control.commands";
import { createInfoCommands } from "../../src/discord/commands/info.commands";
import { createBackupCommands } from "../../src/discord/commands/backup.commands";
import { createSettingsCommands } from "../../src/discord/commands/settings.commands";
import { createLinkCommands } from "../../src/discord/commands/link.commands";
import { MinecraftService } from "../../src/minecraft/minecraft.service";
import { MockServerManager } from "../../src/minecraft/mock-server.manager";
import { LogDispatcher } from "../../src/minecraft/log-dispatcher";
import { RconService } from "../../src/minecraft/rcon.service";
import { LinkService } from "../../src/security/link.service";
import { JoinGuardService } from "../../src/security/join-guard.service";
import { MojangService } from "../../src/integrations/mojang.service";
import { PermissionsBitField } from "discord.js";
import * as path from "node:path";
import * as fs from "node:fs/promises";

describe("Phase 7: Discord Presentation Layer", () => {
  const testDir = path.join(process.cwd(), "tests", "scratch", "discord_test");
  let mockConfigService: any;
  let serverManager: MockServerManager;
  let logDispatcher: LogDispatcher;
  let rconService: RconService;
  let minecraftService: MinecraftService;
  let linkService: LinkService;
  let joinGuardService: JoinGuardService;
  let mojangService: MojangService;

  beforeEach(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
    await fs.mkdir(testDir, { recursive: true });

    mockConfigService = {
      getUserConfig: vi.fn().mockReturnValue({
        java_ram_min: "2G",
        java_ram_max: "4G",
        custom_ip: "play.example.com",
        backup_time: "04:00",
        restart_time: "05:00"
      }),
      getBotConfig: vi.fn().mockReturnValue({
        command_channel_id: "1001",
        admin_role_id: "role_admin",
        player_role_id: "role_mod",
        owner_id: "owner_123",
        installed_version: "1.21.1",
        installed_platform: "paper",
        server_directory: testDir
      }),
      isOnlineMode: vi.fn().mockResolvedValue(false),
      updateUserConfig: vi.fn().mockImplementation(async (cb) => {
        const cfg = mockConfigService.getUserConfig();
        cb(cfg);
      }),
      updateBotConfig: vi.fn().mockImplementation(async (cb) => {
        const cfg = mockConfigService.getBotConfig();
        cb(cfg);
      }),
      reload: vi.fn().mockResolvedValue(undefined)
    };

    serverManager = new MockServerManager();
    logDispatcher = new LogDispatcher(path.join(testDir, "latest.log"));
    rconService = new RconService("127.0.0.1", 25575, () => "pw");
    vi.spyOn(rconService, "sendCommand").mockResolvedValue({ success: true, response: "2 players online" });

    minecraftService = new MinecraftService(
      serverManager,
      rconService,
      logDispatcher,
      mockConfigService
    );

    linkService = new LinkService(path.join(testDir, "mc_links.json"));
    joinGuardService = new JoinGuardService(linkService, rconService, mockConfigService);
    mojangService = new MojangService();
  });

  describe("PermissionManager", () => {
    it("restricts commands to the designated command channel unless user is admin", () => {
      const pm = new PermissionManager(mockConfigService);

      const regularUserInteraction: any = {
        channelId: "9999",
        commandName: "status",
        member: {
          permissions: { has: vi.fn().mockReturnValue(false) },
          roles: { cache: new Map() }
        },
        user: { id: "user_456" }
      };

      const result = pm.isChannelAllowed(regularUserInteraction);
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("<#1001>");

      // Same user in right channel
      regularUserInteraction.channelId = "1001";
      expect(pm.isChannelAllowed(regularUserInteraction).allowed).toBe(true);

      // Admin user in wrong channel
      const adminInteraction: any = {
        channelId: "9999",
        commandName: "status",
        member: {
          permissions: { has: (bit: any) => bit === PermissionsBitField.Flags.Administrator },
          roles: { cache: new Map() }
        },
        user: { id: "admin_789" }
      };
      expect(pm.isChannelAllowed(adminInteraction).allowed).toBe(true);
    });

    it("verifies hierarchical roles correctly", () => {
      const pm = new PermissionManager(mockConfigService);

      const modInteraction: any = {
        member: {
          permissions: { has: vi.fn().mockReturnValue(false) },
          roles: { cache: [{ id: "role_mod" }] }
        },
        user: { id: "mod_1" }
      };

      expect(pm.hasRole(modInteraction, "anyone")).toBe(true);
      expect(pm.hasRole(modInteraction, "whitelist")).toBe(true);
      expect(pm.hasRole(modInteraction, "mod")).toBe(true);
      expect(pm.hasRole(modInteraction, "admin")).toBe(false);

      const adminInteraction: any = {
        member: {
          permissions: { has: vi.fn().mockReturnValue(false) },
          roles: { cache: [{ id: "role_admin" }] }
        },
        user: { id: "admin_1" }
      };
      expect(pm.hasRole(adminInteraction, "admin")).toBe(true);
      expect(pm.hasRole(adminInteraction, "mod")).toBe(true);
    });
  });

  describe("ControlPanelComponent", () => {
    it("builds welcome message if server is not yet installed", () => {
      const pm = new PermissionManager(mockConfigService);
      const cp = new ControlPanelComponent(minecraftService, pm, mockConfigService);

      const embed = cp.buildEmbed(false, false);
      const buttons = cp.buildButtons(false);

      expect(embed.data.title).toContain("Welcome to MC-Bot");
      expect(buttons).toHaveLength(0);
    });

    it("builds control panel with 4 action buttons when server is installed", () => {
      const pm = new PermissionManager(mockConfigService);
      const cp = new ControlPanelComponent(minecraftService, pm, mockConfigService);

      const embed = cp.buildEmbed(true, true);
      const buttons = cp.buildButtons(true);

      expect(embed.data.title).toContain("Control Panel");
      expect(buttons).toHaveLength(1);
      expect(buttons[0].components).toHaveLength(4);
    });

    it("handles button clicks and executes server lifecycle operations", async () => {
      const pm = new PermissionManager(mockConfigService);
      const cp = new ControlPanelComponent(minecraftService, pm, mockConfigService);

      const interaction: any = {
        customId: "cp_start",
        member: {
          permissions: { has: vi.fn().mockReturnValue(false) },
          roles: { cache: [{ id: "role_mod" }] }
        },
        user: { id: "mod_1" },
        deferReply: vi.fn().mockResolvedValue(undefined),
        editReply: vi.fn().mockResolvedValue(undefined),
        reply: vi.fn().mockResolvedValue(undefined)
      };

      await cp.handleButton(interaction);
      expect(interaction.deferReply).toHaveBeenCalledWith({ ephemeral: true });
      expect(interaction.editReply).toHaveBeenCalledWith(expect.stringContaining("✅"));
      expect(await minecraftService.isRunning()).toBe(true);
    });
  });

  describe("Slash Command Modules", () => {
    it("executes /start, /stop, /restart, /kill via MinecraftService", async () => {
      const pm = new PermissionManager(mockConfigService);
      const cp = new ControlPanelComponent(minecraftService, pm, mockConfigService);
      const controlCmds = createControlCommands(minecraftService, cp, mockConfigService);

      const startCmd = controlCmds.find((c) => c.data.name === "start")!;
      const stopCmd = controlCmds.find((c) => c.data.name === "stop")!;

      const mockInteraction: any = {
        deferReply: vi.fn().mockResolvedValue(undefined),
        editReply: vi.fn().mockResolvedValue(undefined)
      };

      await startCmd.execute(mockInteraction);
      expect(await minecraftService.isRunning()).toBe(true);

      await stopCmd.execute(mockInteraction);
      expect(await minecraftService.isRunning()).toBe(false);
    });

    it("executes /status and formats embed response with RCON details", async () => {
      const infoCmds = createInfoCommands(minecraftService, rconService, mockConfigService);
      const statusCmd = infoCmds.find((c) => c.data.name === "status")!;

      await minecraftService.start();

      const mockInteraction: any = {
        deferReply: vi.fn().mockResolvedValue(undefined),
        editReply: vi.fn().mockResolvedValue(undefined)
      };

      await statusCmd.execute(mockInteraction);
      expect(mockInteraction.editReply).toHaveBeenCalledWith(
        expect.objectContaining({
          embeds: expect.arrayContaining([
            expect.objectContaining({
              data: expect.objectContaining({
                title: "Minecraft Server Status"
              })
            })
          ])
        })
      );
    });

    it("executes /mods and lists installed plugins or mods", async () => {
      const infoCmds = createInfoCommands(minecraftService, rconService, mockConfigService);
      const modsCmd = infoCmds.find((c) => c.data.name === "mods")!;

      // Create a plugins folder and dummy jar
      const pluginsDir = path.join(testDir, "plugins");
      await fs.mkdir(pluginsDir, { recursive: true });
      await fs.writeFile(path.join(pluginsDir, "CoreProtect-22.4.jar"), "dummy");
      await fs.writeFile(path.join(pluginsDir, "EssentialsX-2.20.1.jar"), "dummy");

      const mockInteraction: any = {
        deferReply: vi.fn().mockResolvedValue(undefined),
        editReply: vi.fn().mockResolvedValue(undefined)
      };

      await modsCmd.execute(mockInteraction);
      expect(mockInteraction.editReply).toHaveBeenCalledWith(
        expect.objectContaining({
          embeds: expect.arrayContaining([
            expect.objectContaining({
              data: expect.objectContaining({
                title: expect.stringContaining("Installed Plugins (2)"),
                description: expect.stringContaining("CoreProtect-22.4.jar")
              })
            })
          ])
        })
      );
    });

    it("executes /backup commands via BackupService", async () => {
      const mockBackupService: any = {
        createBackup: vi.fn().mockResolvedValue({
          success: true,
          filename: "custom_test.tar.zst",
          sizeBytes: 1048576,
          durationMs: 1500
        }),
        listBackups: vi.fn().mockResolvedValue([
          { filename: "custom_test.tar.zst", sizeBytes: 1048576, type: "custom" }
        ]),
        getBackupFilePath: vi.fn().mockResolvedValue("/path/to/custom_test.tar.zst")
      };

      const backupCmds = createBackupCommands(mockBackupService);
      const backupCmd = backupCmds.find((c) => c.data.name === "backup")!;

      const mockInteraction: any = {
        options: { getString: vi.fn().mockReturnValue("test") },
        deferReply: vi.fn().mockResolvedValue(undefined),
        editReply: vi.fn().mockResolvedValue(undefined)
      };

      await backupCmd.execute(mockInteraction);
      expect(mockBackupService.createBackup).toHaveBeenCalledWith("test");
      expect(mockInteraction.editReply).toHaveBeenCalledWith(expect.stringContaining("✅ Backup created"));
    });

    it("executes /link and /verify workflow cleanly", async () => {
      vi.spyOn(mojangService, "verifyPremiumAccount").mockResolvedValue(false);

      const linkCmds = createLinkCommands(linkService, joinGuardService, mojangService);
      const linkCmd = linkCmds.find((c) => c.data.name === "link")!;
      const verifyCmd = linkCmds.find((c) => c.data.name === "verify")!;

      const mockInteraction: any = {
        options: { getString: vi.fn().mockReturnValue("SteveOffline") },
        user: { id: "12345" },
        deferReply: vi.fn().mockResolvedValue(undefined),
        editReply: vi.fn().mockResolvedValue(undefined)
      };

      await linkCmd.execute(mockInteraction);
      expect(mockInteraction.editReply).toHaveBeenCalledWith(
        expect.stringContaining("Successfully linked Discord to Minecraft username **SteveOffline**")
      );

      // Verify link was stored
      const link = await linkService.getLinkByDiscord("12345");
      expect(link).not.toBeNull();
      expect(link?.mc_username).toBe("SteveOffline");

      // Now simulate player login triggering JoinGuard challenge
      await joinGuardService.handlePlayerLogin("SteveOffline", "mock-uuid");
      const chal = joinGuardService.getActiveChallenge("SteveOffline");
      expect(chal).toBeDefined();

      // Submit verification code via /verify
      const verifyInteraction: any = {
        options: { getString: vi.fn().mockReturnValue(chal!.code) },
        user: { id: "12345" },
        deferReply: vi.fn().mockResolvedValue(undefined),
        editReply: vi.fn().mockResolvedValue(undefined)
      };

      await verifyCmd.execute(verifyInteraction);
      expect(verifyInteraction.editReply).toHaveBeenCalledWith(
        expect.stringContaining("Identiteta potrjena! Imas **30 minut**")
      );
      expect(await linkService.isWithinGrace("SteveOffline")).toBe(true);
    });

    it("executes /settings subcommands to modify configuration", async () => {
      const settingsCmds = createSettingsCommands(mockConfigService);
      const settingsCmd = settingsCmds.find((c) => c.data.name === "settings")!;

      const mockInteraction: any = {
        options: {
          getSubcommand: vi.fn().mockReturnValue("ram"),
          getString: vi.fn().mockReturnValue("8G")
        },
        deferReply: vi.fn().mockResolvedValue(undefined),
        editReply: vi.fn().mockResolvedValue(undefined)
      };

      await settingsCmd.execute(mockInteraction);
      expect(mockConfigService.updateUserConfig).toHaveBeenCalled();
      expect(mockInteraction.editReply).toHaveBeenCalledWith(
        expect.stringContaining("Server RAM set to `8G`")
      );
    });
  });
});
