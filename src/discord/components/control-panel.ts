import {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ButtonInteraction
} from "discord.js";
import { MinecraftService } from "../../minecraft/minecraft.service";
import { PermissionManager } from "../permissions";
import { PlayitService } from "../../integrations/playit.service";
import { IConfigService } from "../../config";
import { logger } from "../../core/logger";

export class ControlPanelComponent {
  constructor(
    private readonly minecraftService: MinecraftService,
    private readonly permissionManager: PermissionManager,
    private readonly configService: IConfigService,
    private readonly playitService?: PlayitService
  ) {}

  public buildEmbed(isOnline: boolean, setupComplete: boolean): EmbedBuilder {
    if (!setupComplete) {
      return new EmbedBuilder()
        .setTitle("👋 Welcome to MC-Bot!")
        .setDescription(
          "This channel is for users to give the bot commands.\n" +
          "*(The bot will **not** listen to commands in other channels)*\n\n" +
          "**First thing you must do is `/setup`** to setup the Minecraft server itself."
        )
        .setColor(0x5865f2);
    }

    const statusText = isOnline ? "🟢 **Online**" : "🔴 **Offline**";
    const nowStr = new Date().toLocaleTimeString();

    return new EmbedBuilder()
      .setTitle("🎛️ Server Control Panel")
      .setDescription("Use the buttons below to manage the Minecraft Server.")
      .setColor(0x5865f2)
      .addFields({ name: "Current Status", value: statusText, inline: true })
      .setFooter({ text: `Auto-updates • Last checked: ${nowStr}` });
  }

  public buildButtons(setupComplete: boolean): ActionRowBuilder<ButtonBuilder>[] {
    if (!setupComplete) {
      return [];
    }

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("cp_start")
        .setLabel("Start")
        .setStyle(ButtonStyle.Success)
        .setEmoji("▶️"),
      new ButtonBuilder()
        .setCustomId("cp_stop")
        .setLabel("Stop")
        .setStyle(ButtonStyle.Danger)
        .setEmoji("🛑"),
      new ButtonBuilder()
        .setCustomId("cp_restart")
        .setLabel("Restart")
        .setStyle(ButtonStyle.Primary)
        .setEmoji("🔄"),
      new ButtonBuilder()
        .setCustomId("cp_status")
        .setLabel("Status")
        .setStyle(ButtonStyle.Secondary)
        .setEmoji("📊")
    );

    return [row];
  }

  public async handleButton(interaction: ButtonInteraction): Promise<void> {
    const customId = interaction.customId;

    switch (customId) {
      case "cp_start":
        await this.handleStart(interaction);
        break;
      case "cp_stop":
        await this.handleStop(interaction);
        break;
      case "cp_restart":
        await this.handleRestart(interaction);
        break;
      case "cp_status":
        await this.handleStatus(interaction);
        break;
      default:
        break;
    }
  }

  private async handleStart(interaction: ButtonInteraction): Promise<void> {
    if (!this.permissionManager.hasRole(interaction, "mod")) {
      await interaction.reply({ content: "❌ You lack the permission to use this button.", ephemeral: true });
      return;
    }

    await interaction.deferReply({ ephemeral: true });
    await interaction.editReply("⏳ Starting server...");

    const res = await this.minecraftService.start();
    if (res.success) {
      await interaction.editReply(`✅ ${res.message}`);
    } else {
      await interaction.editReply(`❌ **Error:** ${res.message}`);
    }
  }

  private async handleStop(interaction: ButtonInteraction): Promise<void> {
    if (!this.permissionManager.hasRole(interaction, "mod")) {
      await interaction.reply({ content: "❌ You lack the permission to use this button.", ephemeral: true });
      return;
    }

    await interaction.deferReply({ ephemeral: true });
    await interaction.editReply("⏳ Stopping server...");

    const res = await this.minecraftService.stop();
    if (res.success) {
      await interaction.editReply(`✅ ${res.message}`);
    } else {
      await interaction.editReply(`❌ **Error:** ${res.message}`);
    }
  }

  private async handleRestart(interaction: ButtonInteraction): Promise<void> {
    if (!this.permissionManager.hasRole(interaction, "mod")) {
      await interaction.reply({ content: "❌ You lack the permission to use this button.", ephemeral: true });
      return;
    }

    await interaction.deferReply({ ephemeral: true });
    await interaction.editReply("⏳ Restarting server...");

    const res = await this.minecraftService.restart();
    if (res.success) {
      await interaction.editReply(`✅ ${res.message}`);
    } else {
      await interaction.editReply(`❌ **Error:** ${res.message}`);
    }
  }

  private async handleStatus(interaction: ButtonInteraction): Promise<void> {
    if (!this.permissionManager.hasRole(interaction, "anyone")) {
      await interaction.reply({ content: "❌ You lack the permission to use this button.", ephemeral: true });
      return;
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const isRunning = await this.minecraftService.isRunning();
      let playitIp = "N/A";

      if (this.playitService) {
        const tunnel = await this.playitService.getTunnelAddress();
        if (tunnel) {
          playitIp = `${tunnel.ip}:${tunnel.port}`;
        }
      }

      const userConfig = this.configService.getUserConfig();
      const ip = userConfig.custom_ip || playitIp;

      const embed = new EmbedBuilder()
        .setTitle("Minecraft Server Status")
        .setColor(isRunning ? 0x57f287 : 0xed4245)
        .addFields(
          { name: "Status", value: isRunning ? "Online" : "Offline", inline: true },
          { name: "Server IP", value: `\`${ip}\``, inline: true }
        );

      await interaction.editReply({ embeds: [embed] });
    } catch (err) {
      logger.error("Error in status button:", err);
      await interaction.editReply("❌ Error fetching status.");
    }
  }
}
