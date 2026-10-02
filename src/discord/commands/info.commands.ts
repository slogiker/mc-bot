import { SlashCommandBuilder, EmbedBuilder } from "discord.js";
import * as fs from "fs/promises";
import * as path from "path";
import { CommandModule } from "./types";
import { MinecraftService } from "../../minecraft/minecraft.service";
import { IRconService } from "../../minecraft/rcon.service";
import { IConfigService } from "../../config";
import { PlayitService } from "../../integrations/playit.service";

export function createInfoCommands(
  minecraftService: MinecraftService,
  rconService: IRconService,
  configService: IConfigService,
  playitService?: PlayitService
): CommandModule[] {
  const statusCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("status")
      .setDescription("Display current server status and player count"),
    roleLevel: "anyone",
    async execute(interaction) {
      await interaction.deferReply();
      const isOnline = await minecraftService.isRunning();
      const botConfig = configService.getBotConfig();
      const userConfig = configService.getUserConfig();

      let playersText = "Server offline";
      if (isOnline) {
        const listRes = await rconService.sendCommand("list");
        playersText = listRes.success ? listRes.response : "Online (players unknown)";
      }

      let ip = userConfig.custom_ip;
      if (!ip && playitService) {
        const tunnel = await playitService.getTunnelAddress();
        if (tunnel) {
          ip = `${tunnel.ip}:${tunnel.port}`;
        }
      }

      const embed = new EmbedBuilder()
        .setTitle("Minecraft Server Status")
        .setColor(isOnline ? 0x57f287 : 0xed4245)
        .addFields(
          { name: "Status", value: isOnline ? "🟢 Online" : "🔴 Offline", inline: true },
          { name: "Address", value: `\`${ip || "N/A"}\``, inline: true },
          { name: "Version", value: botConfig.installed_version || "Not installed", inline: true },
          { name: "Players", value: playersText, inline: false }
        )
        .setTimestamp();

      await interaction.editReply({ embeds: [embed] });
    }
  };

  const ipCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("ip")
      .setDescription("Display the server IP address and port"),
    roleLevel: "anyone",
    async execute(interaction) {
      await interaction.deferReply();
      const userConfig = configService.getUserConfig();
      let ip = userConfig.custom_ip;

      if (!ip && playitService) {
        const tunnel = await playitService.getTunnelAddress();
        if (tunnel) {
          ip = `${tunnel.ip}:${tunnel.port}`;
        }
      }

      if (!ip) {
        await interaction.editReply("❌ No server IP is configured or detected via Playit.");
        return;
      }

      const embed = new EmbedBuilder()
        .setTitle("🌐 Server Connection Info")
        .setColor(0x5865f2)
        .setDescription(`Connect to the Minecraft server at:\n\`\`\`\n${ip}\n\`\`\``)
        .setFooter({ text: "Add this IP to your Minecraft Multiplayer server list" });

      await interaction.editReply({ embeds: [embed] });
    }
  };

  const versionCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("version")
      .setDescription("Display Minecraft server and software version"),
    roleLevel: "anyone",
    async execute(interaction) {
      const botConfig = configService.getBotConfig();
      const userConfig = configService.getUserConfig();

      const embed = new EmbedBuilder()
        .setTitle("📦 Server Version Details")
        .setColor(0x5865f2)
        .addFields(
          { name: "Installed Version", value: botConfig.installed_version || "None", inline: true },
          { name: "Server Type", value: botConfig.installed_platform || "vanilla", inline: true },
          { name: "Allocated RAM", value: userConfig.java_ram_max || "4G", inline: true }
        );

      await interaction.reply({ embeds: [embed] });
    }
  };

  const seedCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("seed")
      .setDescription("Show world seed via RCON"),
    roleLevel: "mod",
    async execute(interaction) {
      await interaction.deferReply();
      const isOnline = await minecraftService.isRunning();
      if (!isOnline) {
        await interaction.editReply("❌ Server is offline. Start the server first to check seed.");
        return;
      }

      const res = await rconService.sendCommand("seed");
      if (res.success) {
        await interaction.editReply(`🌱 **World Seed:**\n\`${res.response}\``);
      } else {
        await interaction.editReply(`❌ Failed to retrieve seed: ${res.error}`);
      }
    }
  };

  const statsCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("stats")
      .setDescription("Display player or server statistics"),
    roleLevel: "anyone",
    async execute(interaction) {
      await interaction.deferReply();
      const isOnline = await minecraftService.isRunning();
      let listOutput = "Server is offline";
      if (isOnline) {
        const res = await rconService.sendCommand("list");
        if (res.success) listOutput = res.response;
      }

      const embed = new EmbedBuilder()
        .setTitle("📊 Server Statistics")
        .setColor(0x5865f2)
        .addFields(
          { name: "Server State", value: isOnline ? "Online" : "Offline", inline: true },
          { name: "Active Players", value: listOutput, inline: false }
        );

      await interaction.editReply({ embeds: [embed] });
    }
  };

  const modsCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("mods")
      .setDescription("List installed mods or plugins"),
    roleLevel: "anyone",
    async execute(interaction) {
      await interaction.deferReply();
      const botConfig = configService.getBotConfig();
      const serverDir = path.isAbsolute(botConfig.server_directory)
        ? botConfig.server_directory
        : path.resolve(botConfig.server_directory);

      const platform = (botConfig.installed_platform || "vanilla").toLowerCase();
      const folderName = platform === "fabric" ? "mods" : "plugins";
      const modDir = path.join(serverDir, folderName);

      try {
        const files = await fs.readdir(modDir);
        const jars = files.filter((f) => f.endsWith(".jar")).sort();

        if (jars.length === 0) {
          await interaction.editReply(`📂 No ${folderName} found in \`${folderName}/\`.`);
          return;
        }

        const list = jars.map((jar) => `• ${jar}`).join("\n");
        const embed = new EmbedBuilder()
          .setTitle(`📦 Installed ${folderName === "mods" ? "Mods" : "Plugins"} (${jars.length})`)
          .setColor(0x5865f2)
          .setDescription(list.length > 4000 ? list.slice(0, 4000) + "\n..." : list);

        await interaction.editReply({ embeds: [embed] });
      } catch {
        await interaction.editReply(`📂 No \`${folderName}/\` directory found. The server may not have any ${folderName} installed.`);
      }
    }
  };

  return [statusCmd, ipCmd, versionCmd, seedCmd, statsCmd, modsCmd];
}
