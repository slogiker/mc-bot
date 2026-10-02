import dotenv from "dotenv";
import fs from "fs/promises";
import path from "path";
import { Client, GatewayIntentBits, TextChannel } from "discord.js";
import { Rcon } from "rcon-client";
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

  let channelId: string | null = null;
  const configPath = path.join(process.cwd(), "data", "bot_config.json");
  try {
    const raw = await fs.readFile(configPath, "utf-8");
    const parsed = JSON.parse(raw);
    channelId = parsed.debug_channel_id || parsed.command_channel_id || null;
  } catch {
    // Config not yet populated or missing
  }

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

  console.log("Usage: node dist/cli.js --rcon <cmd> | --notify <message>");
}

if (require.main === module) {
  main().catch((err) => {
    logger.error("CLI error:", err);
    process.exit(1);
  });
}
