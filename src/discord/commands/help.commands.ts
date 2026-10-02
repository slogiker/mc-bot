import { SlashCommandBuilder, EmbedBuilder } from "discord.js";
import { CommandModule } from "./types";
import { PermissionManager } from "../permissions";

export function createHelpCommands(
  permissionManager: PermissionManager,
  allCommands: CommandModule[]
): CommandModule[] {
  const helpCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("help")
      .setDescription("Display available commands based on your permissions"),
    roleLevel: "anyone",
    async execute(interaction) {
      await interaction.deferReply({ ephemeral: true });

      const publicCmds: string[] = [];
      const modCmds: string[] = [];
      const adminCmds: string[] = [];

      for (const cmd of allCommands) {
        const name = cmd.data.name;
        const desc = (cmd.data as any).description || "No description";

        if (cmd.roleLevel === "anyone") {
          publicCmds.push(`• **/${name}** - ${desc}`);
        } else if (cmd.roleLevel === "mod" || cmd.roleLevel === "whitelist") {
          if (permissionManager.hasRole(interaction, cmd.roleLevel)) {
            modCmds.push(`• **/${name}** - ${desc}`);
          }
        } else if (cmd.roleLevel === "admin") {
          if (permissionManager.hasRole(interaction, "admin")) {
            adminCmds.push(`• **/${name}** - ${desc}`);
          }
        }
      }

      const embed = new EmbedBuilder()
        .setTitle("📖 Minecraft Bot Commands")
        .setColor(0x5865f2)
        .setDescription("Here are the commands available to you:")
        .setTimestamp();

      if (publicCmds.length > 0) {
        embed.addFields({ name: "🌐 General Commands", value: publicCmds.join("\n") });
      }
      if (modCmds.length > 0) {
        embed.addFields({ name: "🛡️ Moderator Commands", value: modCmds.join("\n") });
      }
      if (adminCmds.length > 0) {
        embed.addFields({ name: "⚡ Administrator Commands", value: adminCmds.join("\n") });
      }

      await interaction.editReply({ embeds: [embed] });
    }
  };

  return [helpCmd];
}
