import { ChannelType, PermissionsBitField, ChatInputCommandInteraction, Guild } from "discord.js";
import { IConfigService } from "../../config/types";

export async function setupChannels(
  interaction: ChatInputCommandInteraction,
  guild: Guild,
  configService: IConfigService
): Promise<void> {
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
      (c) => c.type === ChannelType.GuildText && c.name === "commands" && c.parentId === category?.id
    );
    if (!cmdChannel) {
      cmdChannel = await guild.channels.create({
        name: "commands",
        type: ChannelType.GuildText,
        parent: category.id
      });
    }

    // Create or find info channel
    let infoChannel = guild.channels.cache.find(
      (c) => c.type === ChannelType.GuildText && c.name === "server-info" && c.parentId === category?.id
    );
    if (!infoChannel) {
      infoChannel = await guild.channels.create({
        name: "server-info",
        type: ChannelType.GuildText,
        parent: category.id,
        permissionOverwrites: [
          {
            id: guild.roles.everyone.id,
            deny: [PermissionsBitField.Flags.SendMessages]
          }
        ]
      });
    }

    // Create or find debug channel
    let debugChannel = guild.channels.cache.find(
      (c) => c.type === ChannelType.GuildText && c.name === "bot-debug" && c.parentId === category?.id
    );
    if (!debugChannel) {
      debugChannel = await guild.channels.create({
        name: "bot-debug",
        type: ChannelType.GuildText,
        parent: category.id,
        permissionOverwrites: [
          {
            id: guild.roles.everyone.id,
            deny: [PermissionsBitField.Flags.ViewChannel]
          }
        ]
      });
    }

    const config = configService.getBotConfig();
    const adminRole = (config.admin_role_id && guild.roles.cache.get(config.admin_role_id))
      || guild.roles.cache.find((role) => role.name === "MC Admin")
      || await guild.roles.create({ name: "MC Admin" });
    const playerRole = (config.player_role_id && guild.roles.cache.get(config.player_role_id))
      || guild.roles.cache.find((role) => role.name === "MC Player")
      || await guild.roles.create({ name: "MC Player" });

    await configService.updateBotConfig((draft) => {
      draft.guild_id = guild.id;
      draft.admin_role_id = adminRole.id;
      draft.player_role_id = playerRole.id;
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
  } catch (error) {
    await interaction.editReply(`Setup failed. ${error instanceof Error ? error.message : String(error)}`);
  }
}
