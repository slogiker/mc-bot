import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ConfigService } from "../../src/config";
import { LinkService } from "../../src/security/link.service";
import { BotDatabase } from "../../src/storage/bot-database";

describe("Bot SQLite migration", () => {
  let project: string;
  let database: BotDatabase | undefined;

  const dataPath = (filename: string) => path.join(project, "data", filename);

  beforeEach(async () => {
    project = await fs.mkdtemp(path.join(os.tmpdir(), "mc-bot-database-"));
    await fs.mkdir(path.join(project, "data"));
  });
  afterEach(async () => {
    database?.close();
    database = undefined;
    await fs.rm(project, { recursive: true, force: true });
  });

  it("imports old JSON exactly once, including numeric Discord IDs at full precision", async () => {
    const discordId = "1329420868869703805";
    const original = `{"guild_id":${discordId},"server_directory":"existing-world"}`;
    await fs.writeFile(dataPath("bot_config.json"), original);
    await fs.writeFile(dataPath("user_config.json"), '{"backup_time":"16:30"}');
    await fs.writeFile(dataPath("mc_links.json"), JSON.stringify({
      [discordId]: { mc_username: "Steve", is_premium: true, linked_at: "2025-01-01" }
    }));

    database = new BotDatabase(project);
    const config = new ConfigService(project, database);
    await config.init();
    expect(config.getBotConfig().guild_id).toBe(discordId);
    expect(config.getBotConfig().server_directory).toBe("existing-world");
    expect(config.getUserConfig().backup_time).toBe("16:30");

    const links = new LinkService(undefined, database);
    expect((await links.getLinkByDiscord(discordId))?.mc_username).toBe("Steve");
    await expect(links.linkAccount("other", "steve", true)).rejects.toThrow("already linked");
    expect(Object.keys(await links.getAllLinks())).toEqual([discordId]);

    await config.updateUserConfig((draft) => { draft.backup_time = "17:45"; });
    expect(await fs.readFile(dataPath("bot_config.json"), "utf8")).toBe(original);

    database.close();
    database = new BotDatabase(project);
    const restarted = new ConfigService(project, database);
    await restarted.init();
    expect(restarted.getUserConfig().backup_time).toBe("17:45");
  });

  it("rolls back a failed import so the corrected JSON can be retried", async () => {
    await fs.writeFile(dataPath("mc_links.json"), "invalid json");
    expect(() => new BotDatabase(project)).toThrow("Could not import legacy data");
    await fs.writeFile(dataPath("mc_links.json"), "{}");

    database = new BotDatabase(project);
    const config = new ConfigService(project, database);
    await config.init();
    expect(config.getUserConfig().java_ram_max).toBe("4G");
  });
});
