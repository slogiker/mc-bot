import { SlashCommandBuilder, EmbedBuilder } from "discord.js";
import { CommandModule } from "./types";
import { IConfigService, UserConfig } from "../../config/types";

export function createSettingsCommands(configService: IConfigService): CommandModule[] {
  const settingsCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("settings")
      .setDescription("View or update server configuration settings")
      .addSubcommand((sub) =>
        sub.setName("view").setDescription("View current server configuration")
      )
      .addSubcommand((sub) =>
        sub
          .setName("ram")
          .setDescription("Update server RAM allocation")
          .addStringOption((opt) =>
            opt.setName("amount").setDescription("RAM amount (e.g. 4G, 8G)").setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("backup_time")
          .setDescription("Set daily backup time in 24h format (HH:MM)")
          .addStringOption((opt) =>
            opt.setName("time").setDescription("Time in HH:MM format").setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("restart_time")
          .setDescription("Set daily restart time in 24h format (HH:MM)")
          .addStringOption((opt) =>
            opt.setName("time").setDescription("Time in HH:MM format").setRequired(true)
          )
      ),
    roleLevel: "admin",
    async execute(interaction) {
      await interaction.deferReply({ ephemeral: true });
      const subcommand = interaction.options.getSubcommand();
      const userConfig = configService.getUserConfig();
      const botConfig = configService.getBotConfig();
      const isOnlineMode = await configService.isOnlineMode();

      if (subcommand === "view") {
        const embed = new EmbedBuilder()
          .setTitle("⚙️ Bot & Server Settings")
          .setColor(0x5865f2)
          .addFields(
            { name: "Allocated RAM", value: userConfig.java_ram_max || "4G", inline: true },
            { name: "Server Type", value: botConfig.installed_platform || "vanilla", inline: true },
            { name: "Online Mode", value: isOnlineMode ? "Enabled" : "Disabled (Offline)", inline: true },
            { name: "Backup Schedule", value: userConfig.backup_time || "04:00", inline: true },
            { name: "Restart Schedule", value: userConfig.restart_time || "05:00", inline: true },
            { name: "Server IP", value: userConfig.custom_ip || "Auto-detect", inline: true },
            { name: "Command Channel", value: botConfig.command_channel_id ? `<#${botConfig.command_channel_id}>` : "Not set", inline: true },
            { name: "Info Channel", value: botConfig.info_channel_id ? `<#${botConfig.info_channel_id}>` : "Not set", inline: true },
            { name: "Debug Channel", value: botConfig.debug_channel_id ? `<#${botConfig.debug_channel_id}>` : "Not set", inline: true }
          );

        await interaction.editReply({ embeds: [embed] });
        return;
      }

      if (subcommand === "ram") {
        const amount = interaction.options.getString("amount", true).trim().toUpperCase();
        if (!/^\d+[GM]$/.test(amount)) {
          await interaction.editReply("❌ Invalid RAM format. Use e.g. `4G` or `2048M`.");
          return;
        }

        await configService.updateUserConfig((draft: UserConfig) => {
          draft.java_ram_max = amount;
        });
        await interaction.editReply(`✅ Server RAM set to \`${amount}\`. Restart server to apply.`);
        return;
      }

      if (subcommand === "backup_time") {
        const time = interaction.options.getString("time", true).trim();
        if (!/^\d{2}:\d{2}$/.test(time)) {
          await interaction.editReply("❌ Invalid time format. Use HH:MM in 24-hour format (e.g. 04:00).");
          return;
        }

        await configService.updateUserConfig((draft: UserConfig) => {
          draft.backup_time = time;
        });
        await interaction.editReply(`✅ Daily backup schedule updated to \`${time}\`.`);
        return;
      }

      if (subcommand === "restart_time") {
        const time = interaction.options.getString("time", true).trim();
        if (!/^\d{2}:\d{2}$/.test(time)) {
          await interaction.editReply("❌ Invalid time format. Use HH:MM in 24-hour format (e.g. 05:00).");
          return;
        }

        await configService.updateUserConfig((draft: UserConfig) => {
          draft.restart_time = time;
        });
        await interaction.editReply(`✅ Daily restart schedule updated to \`${time}\`.`);
        return;
      }
    }
  };

  return [settingsCmd];
}
