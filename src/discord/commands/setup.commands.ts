import {
  SlashCommandBuilder,
  ChannelType,
  PermissionsBitField,
  GuildTextBasedChannel
} from "discord.js";
import { CommandModule } from "./types";
import { IConfigService, BotConfig } from "../../config/types";
import { InstallerService } from "../../integrations/installer.service";
import { VersionService } from "../../integrations/version.service";

export function createSetupCommands(
  configService: IConfigService,
  installerService?: InstallerService,
  versionService?: VersionService
): CommandModule[] {
  const setupCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("setup")
      .setDescription("Set up Discord channels and server installation")
      .addSubcommand((sub) =>
        sub.setName("channels").setDescription("Automatically configure Discord channels and roles")
      )
      .addSubcommand((sub) =>
        sub
          .setName("install")
          .setDescription("Download and install Minecraft server software")
          .addStringOption((opt) =>
            opt.setName("version").setDescription("Minecraft version (e.g. 1.21.1)").setRequired(true)
          )
          .addStringOption((opt) =>
            opt
              .setName("type")
              .setDescription("Server software type")
              .setRequired(false)
              .addChoices(
                { name: "Paper (Recommended)", value: "paper" },
                { name: "Vanilla", value: "vanilla" },
                { name: "Fabric", value: "fabric" }
              )
          )
      ),
    roleLevel: "admin",
    async execute(interaction) {
      await interaction.deferReply({ ephemeral: true });
      const subcommand = interaction.options.getSubcommand();
      const guild = interaction.guild;

      if (!guild) {
        await interaction.editReply("❌ This command can only be used in a Discord server.");
        return;
      }

      if (subcommand === "channels") {
        try {
          // Check for existing or create category
          let category = guild.channels.cache.find(
            (c) => c.type === ChannelType.GuildCategory && c.name.toLowerCase().includes("minecraft")
          );

          if (!category) {
            category = await guild.channels.create({
              name: "Minecraft Server",
              type: ChannelType.GuildCategory
            });
          }

          // Create or find commands channel
          let cmdChannel = guild.channels.cache.find(
            (c) => c.name === "commands" && c.parentId === category?.id
          ) as GuildTextBasedChannel;
          if (!cmdChannel) {
            cmdChannel = (await guild.channels.create({
              name: "commands",
              type: ChannelType.GuildText,
              parent: category.id
            })) as GuildTextBasedChannel;
          }

          // Create or find info channel
          let infoChannel = guild.channels.cache.find(
            (c) => c.name === "server-info" && c.parentId === category?.id
          ) as GuildTextBasedChannel;
          if (!infoChannel) {
            infoChannel = (await guild.channels.create({
              name: "server-info",
              type: ChannelType.GuildText,
              parent: category.id,
              permissionOverwrites: [
                {
                  id: guild.roles.everyone.id,
                  deny: [PermissionsBitField.Flags.SendMessages]
                }
              ]
            })) as GuildTextBasedChannel;
          }

          // Create or find debug channel
          let debugChannel = guild.channels.cache.find(
            (c) => c.name === "bot-debug" && c.parentId === category?.id
          ) as GuildTextBasedChannel;
          if (!debugChannel) {
            debugChannel = (await guild.channels.create({
              name: "bot-debug",
              type: ChannelType.GuildText,
              parent: category.id,
              permissionOverwrites: [
                {
                  id: guild.roles.everyone.id,
                  deny: [PermissionsBitField.Flags.ViewChannel]
                }
              ]
            })) as GuildTextBasedChannel;
          }

          await configService.updateBotConfig((draft: BotConfig) => {
            draft.command_channel_id = cmdChannel.id;
            draft.info_channel_id = infoChannel.id;
            draft.debug_channel_id = debugChannel.id;
          });

          await interaction.editReply(
            `✅ Channels configured successfully!\n` +
            `• Commands: <#${cmdChannel.id}>\n` +
            `• Info: <#${infoChannel.id}>\n` +
            `• Debug: <#${debugChannel.id}>`
          );
        } catch (err: any) {
          await interaction.editReply(`❌ Failed to create channels: ${err.message}`);
        }
        return;
      }

      if (subcommand === "install") {
        if (!installerService || !versionService) {
          await interaction.editReply("❌ Installer services are not loaded.");
          return;
        }

        const version = interaction.options.getString("version", true);
        const serverType = interaction.options.getString("type") || "paper";

        await interaction.editReply(`⏳ Resolving download URL for **${serverType}** version **${version}**...`);

        try {
          const downloadUrl = await versionService.getDownloadUrl(serverType, version);
          if (!downloadUrl) {
            await interaction.editReply(`❌ Could not resolve download URL for ${serverType} ${version}.`);
            return;
          }

          await interaction.editReply(`⏳ Downloading and configuring server...`);
          await installerService.installServer(downloadUrl);

          await configService.updateBotConfig((draft: BotConfig) => {
            draft.installed_version = version;
            draft.installed_platform = serverType;
          });

          await interaction.editReply(`✅ Successfully installed **${serverType}** **${version}**!`);
        } catch (err: any) {
          await interaction.editReply(`❌ Installation failed: ${err.message}`);
        }
      }
    }
  };

  return [setupCmd];
}
