import { ChatInputCommandInteraction, ButtonInteraction, PermissionsBitField } from "discord.js";
import { IConfigService } from "../config";

export type RoleLevel = "admin" | "mod" | "whitelist" | "anyone";

export class PermissionManager {
  constructor(private readonly configService: IConfigService) {}

  public isChannelAllowed(interaction: ChatInputCommandInteraction | ButtonInteraction): {
    allowed: boolean;
    reason?: string;
  } {
    const botConfig = this.configService.getBotConfig();
    if (botConfig.guild_id && interaction.guildId !== botConfig.guild_id) {
      return { allowed: false, reason: "This bot is configured for a different Discord server." };
    }
    const commandChannelId = botConfig.command_channel_id;

    if (!commandChannelId || !interaction.channelId) {
      return { allowed: true };
    }

    // Allow /setup or admin anywhere if channel check fails
    if ("commandName" in interaction && interaction.commandName === "setup") {
      return { allowed: true };
    }

    if (this.isGuildAdmin(interaction)) {
      return { allowed: true };
    }

    if (interaction.channelId !== commandChannelId) {
      return {
        allowed: false,
        reason: `❌ Commands can only be used in <#${commandChannelId}>.`
      };
    }

    return { allowed: true };
  }

  public hasRole(
    interaction: ChatInputCommandInteraction | ButtonInteraction,
    requiredLevel: RoleLevel
  ): boolean {
    if (requiredLevel === "anyone") {
      return true;
    }

    if (this.isGuildAdmin(interaction)) {
      return true;
    }

    const member = interaction.member as any;
    if (!member) {
      return false;
    }

    let roleIds: string[] = [];
    if (member.roles && member.roles.cache) {
      if (Array.isArray(member.roles.cache)) {
        roleIds = member.roles.cache.map((r: any) => (typeof r === "string" ? r : r.id));
      } else if (typeof member.roles.cache.map === "function") {
        roleIds = member.roles.cache.map((r: any) => (typeof r === "string" ? r : r.id));
      } else if (typeof member.roles.cache.values === "function") {
        roleIds = Array.from(member.roles.cache.values()).map((r: any) => (typeof r === "string" ? r : r.id));
      }
    }

    const botConfig = this.configService.getBotConfig();
    const adminRoleId = botConfig.admin_role_id;
    const playerRoleId = botConfig.player_role_id;
    const ownerRoleId = botConfig.owner_role_id;

    const isOwner = ownerRoleId ? roleIds.includes(ownerRoleId) : false;
    if (isOwner) return true;

    const isAdmin = adminRoleId ? roleIds.includes(adminRoleId) : false;
    if (isAdmin) return true;
    if (requiredLevel === "admin") return false;

    const isPlayer = playerRoleId ? roleIds.includes(playerRoleId) : false;
    if (isPlayer) return true;
    if (requiredLevel === "mod") return false;

    if (requiredLevel === "whitelist") return true;

    return false;
  }

  public isGuildAdmin(interaction: ChatInputCommandInteraction | ButtonInteraction): boolean {
    const ownerId = this.configService.getBotConfig().owner_id;
    if (ownerId && interaction.user && interaction.user.id === ownerId) {
      return true;
    }

    const member = interaction.member as any;
    if (member && member.permissions && typeof member.permissions.has === "function") {
      return member.permissions.has(PermissionsBitField.Flags.Administrator);
    }
    return false;
  }
}
