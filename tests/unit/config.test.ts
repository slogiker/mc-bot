import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "fs/promises";
import path from "path";
import os from "os";
import { ConfigService } from "../../src/config/config.service";
import { UserConfigSchema, ramToMb } from "../../src/config/schemas";

describe("Phase 3: Configuration & Validation", () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "mc-bot-config-test-"));
    await fs.mkdir(path.join(tempDir, "data"), { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("converts RAM strings to megabytes correctly", () => {
    expect(ramToMb("2G")).toBe(2048);
    expect(ramToMb("4G")).toBe(4096);
    expect(ramToMb("512M")).toBe(512);
    expect(ramToMb("invalid")).toBe(0);
  });

  it("validates that java_ram_min cannot exceed java_ram_max", () => {
    const invalid = {
      java_ram_min: "6G",
      java_ram_max: "4G",
    };
    const result = UserConfigSchema.safeParse(invalid);
    expect(result.success).toBe(false);
  });

  it("creates default configs when files do not exist", async () => {
    const service = new ConfigService(tempDir);
    await service.init();

    const userCfg = service.getUserConfig();
    const botCfg = service.getBotConfig();

    expect(userCfg.java_ram_min).toBe("2G");
    expect(userCfg.java_ram_max).toBe("4G");
    expect(userCfg.backup_keep_days).toBe(7);
    expect(botCfg.server_directory).toBe("./mc-server");

    // Verify files were actually written to disk
    const userFileExists = await fs
      .access(path.join(tempDir, "data", "user_config.json"))
      .then(() => true)
      .catch(() => false);
    expect(userFileExists).toBe(true);
  });

  it("performs atomic updates to user_config and bot_config", async () => {
    const service = new ConfigService(tempDir);
    await service.init();

    await service.updateUserConfig((draft) => {
      draft.java_ram_max = "8G";
      draft.backup_keep_days = 14;
    });

    expect(service.getUserConfig().java_ram_max).toBe("8G");
    expect(service.getUserConfig().backup_keep_days).toBe(14);

    // Verify on disk
    const saved = JSON.parse(
      await fs.readFile(path.join(tempDir, "data", "user_config.json"), "utf-8")
    );
    expect(saved.java_ram_max).toBe("8G");
    expect(saved.backup_keep_days).toBe(14);

    await service.updateBotConfig((draft) => {
      draft.guild_id = "123456789";
      draft.spawn_x = 100;
    });

    expect(service.getBotConfig().guild_id).toBe("123456789");
    expect(service.getBotConfig().spawn_x).toBe(100);
  });

  it("self-repairs missing keys from an incomplete config file", async () => {
    const incompleteUserConfig = {
      java_ram_min: "3G",
      java_ram_max: "6G",
      // all other fields missing
    };

    await fs.writeFile(
      path.join(tempDir, "data", "user_config.json"),
      JSON.stringify(incompleteUserConfig),
      "utf-8"
    );

    const service = new ConfigService(tempDir);
    await service.init();

    const loaded = service.getUserConfig();
    expect(loaded.java_ram_min).toBe("3G");
    expect(loaded.java_ram_max).toBe("6G");
    expect(loaded.backup_time).toBe("03:00"); // restored default
    expect(loaded.permissions).toBeDefined(); // restored default
  });

  it("backs up corrupt JSON file and recreates valid configuration", async () => {
    const corruptFile = path.join(tempDir, "data", "user_config.json");
    await fs.writeFile(corruptFile, "{ invalid json content ...", "utf-8");

    const service = new ConfigService(tempDir);
    await service.init();

    // Verify valid defaults were loaded
    expect(service.getUserConfig().java_ram_min).toBe("2G");

    // Verify .bak file was created
    const files = await fs.readdir(path.join(tempDir, "data"));
    const backupFile = files.find((f) => f.includes(".bak"));
    expect(backupFile).toBeDefined();
  });

  it("migrates legacy root config.json to user_config.json and bot_config.json", async () => {
    const legacyConfig = {
      java_xms: "1G",
      java_xmx: "3G",
      backup_time: "02:00",
      backup_retention_days: 5,
      guild_id: "998877",
      server_directory: "./custom-mc",
    };

    await fs.writeFile(
      path.join(tempDir, "config.json"),
      JSON.stringify(legacyConfig),
      "utf-8"
    );

    const service = new ConfigService(tempDir);
    await service.init();

    expect(service.getUserConfig().java_ram_min).toBe("1G");
    expect(service.getUserConfig().java_ram_max).toBe("3G");
    expect(service.getUserConfig().backup_keep_days).toBe(5);
    expect(service.getBotConfig().guild_id).toBe("998877");
    expect(service.getBotConfig().server_directory).toBe("./custom-mc");

    // Verify old config was renamed to .backup
    const backupExists = await fs
      .access(path.join(tempDir, "config.json.backup"))
      .then(() => true)
      .catch(() => false);
    expect(backupExists).toBe(true);
  });

  it("reads dynamic properties from server.properties", async () => {
    const mcServerDir = path.join(tempDir, "mc-server");
    await fs.mkdir(mcServerDir, { recursive: true });

    await fs.writeFile(
      path.join(mcServerDir, "server.properties"),
      `
# Minecraft server properties
level-name=custom_world_name
online-mode=true
white-list=true
server-port=25565
`,
      "utf-8"
    );

    const service = new ConfigService(tempDir);
    await service.init();

    expect(await service.getWorldFolder()).toBe("custom_world_name");
    expect(await service.isOnlineMode()).toBe(true);
    expect(await service.isWhitelistEnabled()).toBe(true);
  });

  it("resolves role permissions by matching role names to IDs", async () => {
    const service = new ConfigService(tempDir);
    await service.init();

    const mockRoles = [
      { id: "1001", name: "MC Admin" },
      { id: "1002", name: "MC Player" },
      { id: "1003", name: "Unrelated Role" },
    ];

    const resolved = service.resolveRolePermissions(mockRoles, "9999");
    expect(resolved["9999"]).toBeDefined(); // @everyone default role
    expect(resolved["1001"]).toBeDefined(); // MC Admin
    expect(resolved["1001"]).toContain("start");
    expect(resolved["1002"]).toBeDefined(); // MC Player
    expect(resolved["1003"]).toBeUndefined();
  });
});
