import { SlashCommandBuilder } from "discord.js";
import { CommandModule } from "./types";
import { MinecraftService } from "../../minecraft/minecraft.service";
import { ControlPanelComponent } from "../components/control-panel";
import { IConfigService } from "../../config";

export function createControlCommands(
  minecraftService: MinecraftService,
  controlPanel: ControlPanelComponent,
  configService: IConfigService
): CommandModule[] {
  const startCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("start")
      .setDescription("Start the Minecraft server"),
    roleLevel: "mod",
    async execute(interaction) {
      await interaction.deferReply();
      const res = await minecraftService.start();
      if (res.success) {
        await interaction.editReply(`✅ ${res.message}`);
      } else {
        await interaction.editReply(`❌ **Error:** ${res.message}`);
      }
    }
  };

  const stopCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("stop")
      .setDescription("Gracefully stop the Minecraft server"),
    roleLevel: "mod",
    async execute(interaction) {
      await interaction.deferReply();
      const res = await minecraftService.stop();
      if (res.success) {
        await interaction.editReply(`✅ ${res.message}`);
      } else {
        await interaction.editReply(`❌ **Error:** ${res.message}`);
      }
    }
  };

  const restartCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("restart")
      .setDescription("Restart the Minecraft server"),
    roleLevel: "mod",
    async execute(interaction) {
      await interaction.deferReply();
      const res = await minecraftService.restart();
      if (res.success) {
        await interaction.editReply(`✅ ${res.message}`);
      } else {
        await interaction.editReply(`❌ **Error:** ${res.message}`);
      }
    }
  };

  const killCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("kill")
      .setDescription("Forcefully terminate the Minecraft server process"),
    roleLevel: "admin",
    async execute(interaction) {
      await interaction.deferReply();
      const res = await minecraftService.kill();
      if (res.success) {
        await interaction.editReply(`⚠️ ${res.message}`);
      } else {
        await interaction.editReply(`❌ **Error:** ${res.message}`);
      }
    }
  };

  const controlCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("control")
      .setDescription("Display the server Control Panel"),
    roleLevel: "mod",
    async execute(interaction) {
      const isOnline = await minecraftService.isRunning();
      const installed = Boolean(configService.getBotConfig().installed_version);
      const embed = controlPanel.buildEmbed(isOnline, installed);
      const rows = controlPanel.buildButtons(installed);
      await interaction.reply({ embeds: [embed], components: rows });
    }
  };

  return [startCmd, stopCmd, restartCmd, killCmd, controlCmd];
}
