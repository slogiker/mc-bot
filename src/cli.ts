import { BotDatabase } from "./storage/bot-database";
import dotenv from "dotenv";
import { Client, GatewayIntentBits, TextChannel } from "discord.js";
import { Rcon } from "rcon-client";
import { ConfigService } from "./config";
import { TmuxServerManager } from "./minecraft/tmux-server.manager";
import { archiveWorld } from "./minecraft/world-archive";
import { logger } from "./core/logger";

dotenv.config();

async function handleRcon(cmd: string): Promise<void> {
  const host = process.env.RCON_HOST || "127.0.0.1";
  const port = parseInt(process.env.RCON_PORT || "25575", 10);
  const password = process.env.RCON_PASSWORD || "mc-bot-rcon";

  try {
    const rcon = await Rcon.connect({ host, port, password });
    const response = await rcon.send(cmd);
    console.log(response);
    await rcon.end();
  } catch (err) {
    logger.error("RCON command failed:", err);
    process.exit(1);
  }
}

async function handleNotify(message: string): Promise<void> {
  const token = process.env.BOT_TOKEN || process.env.DISCORD_TOKEN;
  if (!token) {
    logger.warn("Cannot send Discord notification: BOT_TOKEN is missing.");
    return;
  }

  const database = new BotDatabase(process.cwd());
  const config = new ConfigService(process.cwd(), database);
  const channelId = await config.init().then(() => {
    const bot = config.getBotConfig();
    return bot.debug_channel_id || bot.command_channel_id;
  }).finally(() => database.close());

  if (!channelId) {
    logger.warn("Cannot send Discord notification: No debug or command channel configured.");
    return;
  }

  const client = new Client({ intents: [GatewayIntentBits.Guilds] });

  try {
    await client.login(token);
    const channel = await client.channels.fetch(channelId);
    if (channel && channel.isTextBased()) {
      await (channel as TextChannel).send(message);
    }
    await client.destroy();
  } catch (err) {
    logger.error("Failed to send notification via Discord:", err);
    client.destroy();
    process.exit(1);
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const rconIdx = args.indexOf("--rcon");
  const notifyIdx = args.indexOf("--notify");

  const rconCmd = rconIdx !== -1 ? args[rconIdx + 1] : undefined;
  const notifyMsg = notifyIdx !== -1 ? args[notifyIdx + 1] : undefined;

  if (rconCmd) {
    await handleRcon(rconCmd);
    return;
  }

  if (notifyMsg) {
    await handleNotify(notifyMsg);
    return;
  }

  if (args[0] === "--archive-world" || args[0] === "--resume-on-start") {
    const database = new BotDatabase(process.cwd());
    try {
      const config = new ConfigService(process.cwd(), database);
      await config.init();
      if (args[0] === "--resume-on-start") {
        await config.updateBotConfig((draft) => {
          draft.update_restart_pending = "restart";
        });
        return;
      }

      if (await new TmuxServerManager(config).isRunning()) {
        throw new Error("Stop Minecraft before archiving the world.");
      }
      const archive = await archiveWorld(config.getBotConfig().server_directory, await config.getWorldFolder());
      console.log(`World archived at ${archive}`);
      return;
    } finally {
      database.close();
    }
  }

  console.log("Usage: node dist/cli.js --rcon <cmd> | --notify <message> | --resume-on-start | --archive-world");
}

if (require.main === module) {
  main().catch((err) => {
    logger.error("CLI error:", err);
    process.exit(1);
  });
}
