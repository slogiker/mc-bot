// Slash command module for Modrinth discovery and software version checks.
import { SlashCommandBuilder, EmbedBuilder } from "discord.js";
import { CommandModule } from "./types";
import { ModrinthService } from "../../integrations/modrinth.service";
import { IConfigService } from "../../config";
import { VersionService } from "../../integrations/version.service";

export function createModsCommands(
  modrinthService: ModrinthService,
  configService: IConfigService,
  versionService?: VersionService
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
      const platform = configService.getBotConfig().installed_platform;
      const compatiblePlatform = platform === "fabric" || platform === "paper" ? platform : undefined;

      const results = await modrinthService.search(query, 5, compatiblePlatform);

      if (!results || results.length === 0) {
        await interaction.editReply(`ℹ️ No mods found matching "${query}".`);
        return;
      }

      const embed = new EmbedBuilder()
        .setTitle(`🔍 Modrinth Results for "${query}"`)
        .setColor(0x00af5c)
        .setFooter({
          text: compatiblePlatform
            ? `Filtered for ${compatiblePlatform}. Check the project page for this Minecraft version and its dependencies.`
            : "No installed platform detected. Results are unfiltered; verify compatibility before installing."
        })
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
      .setDescription("Check the installed version and whether a newer release exists"),
    roleLevel: "admin",
    async execute(interaction) {
      await interaction.deferReply({ ephemeral: true });
      const botConfig = configService.getBotConfig();
      const platform = botConfig.installed_platform;
      const installed = botConfig.installed_version || null;
      if (!installed || (platform !== "paper" && platform !== "vanilla" && platform !== "fabric")) {
        await interaction.editReply("📦 No installed Minecraft version is recorded yet. Use `/setup install` first.");
        return;
      }

      const lines = [`📦 Installed: **${platform} ${installed}**`];
      try {
        const latest = versionService ? (await versionService.getVersions(platform, 1))[0] ?? null : null;
        lines.push(latest ? `🌐 Newest release: **${latest}**` : "🌐 Newest release: unavailable right now.");
        lines.push(latest && latest !== installed
          ? "A different release is published. Read its notes and take a backup before changing software."
          : "This matches the newest published release.");
      } catch {
        lines.push("🌐 Newest release: unavailable right now.");
      }
      lines.push("Software changes are a dashboard operation; `/update` only reports.");
      await interaction.editReply(lines.join("\n"));
    }
  };

  return [modSearchCmd, updateCmd];
}
