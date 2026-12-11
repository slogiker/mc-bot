// Slash command module for Modrinth discovery and software version checks.
import { SlashCommandBuilder, EmbedBuilder } from "discord.js";
import { CommandModule } from "./types";
import { ModrinthService } from "../../integrations/modrinth.service";
import { IConfigService } from "../../config";
import { previewUpgrade, upgradeVersionPattern } from "../../integrations/upgrade-preview";
import { VersionService } from "../../integrations/version.service";

export function createModsCommands(
  modrinthService: ModrinthService,
  configService: IConfigService,
  versionService?: VersionService,
  serverDirectory?: () => string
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
      const compatiblePlatform = platform === "fabric" || platform === "paper" || platform === "forge" || platform === "neoforge" ? platform : undefined;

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
      .setDescription("Preview server and add-on compatibility without changing files")
      .addStringOption((opt) => opt.setName("version").setDescription("Target Minecraft release; defaults to available release")),
    roleLevel: "admin",
    async execute(interaction) {
      await interaction.deferReply({ ephemeral: true });
      const botConfig = configService.getBotConfig();
      const platform = botConfig.installed_platform;
      const installed = botConfig.installed_version || null;
      if (!installed || (platform !== "paper" && platform !== "vanilla" && platform !== "fabric" && platform !== "forge" && platform !== "neoforge")) {
        await interaction.editReply("📦 No installed Minecraft version is recorded yet. Use `/setup install` first.");
        return;
      }

      try {
        const requested = interaction.options.getString("version")?.trim();
        const pinned = platform === "forge" || platform === "neoforge";
        const target = requested || (pinned ? installed : (await versionService?.getVersions(platform, 1))?.[0]);
        if (!serverDirectory || !target || !upgradeVersionPattern.test(target)) {
          await interaction.editReply("Provide a valid target version, e.g. 1.21.1. No files were changed."); return;
        }
        const preview = await previewUpgrade(serverDirectory(), platform, target);
        const lines = [`**${platform} ${installed} → ${target}**`,
          ...(pinned ? ["Forge and NeoForge upgrades are not supported; only pinned fresh installs."] : []),
          preview.blocked ? "Some add-ons need manual review." : "No blocker found by the add-on scan; startup has not been tested."];
        for (const addon of preview.addons.slice(0, 10)) {
          const value = addon.status === "candidate" ? addon.candidateFile + " · " + addon.candidateVersion : addon.reason;
          lines.push((addon.installedFile + ": " + value).replace(/[\r\n]/g, " ").slice(0, 130));
        }
        if (preview.addons.length > 10) lines.push(`… ${preview.addons.length - 10} more.`);
        lines.push("Preview only. No files were changed.");
        await interaction.editReply({ content: lines.join("\n"), allowedMentions: { parse: [] } });
      } catch {
        await interaction.editReply("Could not check compatibility. No files were changed.");
      }
    }
  };

  return [modSearchCmd, updateCmd];
}
