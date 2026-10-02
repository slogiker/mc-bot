import { SlashCommandBuilder, EmbedBuilder } from "discord.js";
import { CommandModule } from "./types";
import { ModrinthService } from "../../integrations/modrinth.service";
import { IConfigService } from "../../config";

export function createModsCommands(
  modrinthService: ModrinthService,
  configService: IConfigService
): CommandModule[] {
  const modSearchCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("mod_search")
      .setDescription("Search for Minecraft mods or plugins on Modrinth")
      .addStringOption((opt) =>
        opt.setName("query").setDescription("Search terms").setRequired(true)
      ),
    roleLevel: "mod",
    async execute(interaction) {
      await interaction.deferReply();
      const query = interaction.options.getString("query", true);

      const results = await modrinthService.search(query, 5);

      if (!results || results.length === 0) {
        await interaction.editReply(`ℹ️ No mods found matching "${query}".`);
        return;
      }

      const embed = new EmbedBuilder()
        .setTitle(`🔍 Modrinth Results for "${query}"`)
        .setColor(0x00af5c)
        .setDescription(
          results
            .map(
              (hit) =>
                `• **[${hit.title}](https://modrinth.com/${hit.projectType}/${hit.slug})** (${hit.downloads.toLocaleString()} downloads)\n  ${hit.description.slice(0, 100)}...`
            )
            .join("\n\n")
        );

      await interaction.editReply({ embeds: [embed] });
    }
  };

  const updateCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("update")
      .setDescription("Check server software version"),
    roleLevel: "admin",
    async execute(interaction) {
      await interaction.deferReply({ ephemeral: true });
      const botConfig = configService.getBotConfig();
      await interaction.editReply(
        `📦 Currently installed version: **${botConfig.installed_version || "Unknown"}**.\n` +
        `Use \`/setup\` to switch or reinstall server versions.`
      );
    }
  };

  return [modSearchCmd, updateCmd];
}
