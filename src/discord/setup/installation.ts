import { ChatInputCommandInteraction, SlashCommandSubcommandBuilder } from "discord.js";
import { IConfigService } from "../../config/types";
import { InstallerService, ServerInstallOptions } from "../../integrations/installer.service";
import { VersionService } from "../../integrations/version.service";
import { SoftwareService, downloadToFile } from "../../integrations/software.service";
import { assertJarOnlyAllowed } from "../../integrations/upgrade-preview";
import * as path from "node:path";

export function addInstallOptions(subcommand: SlashCommandSubcommandBuilder): SlashCommandSubcommandBuilder {
  return subcommand
    .setName("install")
    .setDescription("Install Minecraft server software and configure the world")
    .addStringOption((option) => option
      .setName("version").setDescription("Minecraft version, for example 1.21.1 or latest").setRequired(true))
    .addStringOption((option) => option
      .setName("type").setDescription("Server software, Paper by default")
      .addChoices(
        { name: "Paper", value: "paper" },
        { name: "Vanilla", value: "vanilla" },
        { name: "Fabric", value: "fabric" },
        { name: "Forge (fresh 1.21.1)", value: "forge" },
        { name: "NeoForge (fresh 1.21.1)", value: "neoforge" }
      ))
    .addStringOption((option) => option
      .setName("difficulty").setDescription("World difficulty")
      .addChoices(
        { name: "Peaceful", value: "peaceful" },
        { name: "Easy", value: "easy" },
        { name: "Normal", value: "normal" },
        { name: "Hard", value: "hard" }
      ))
    .addStringOption((option) => option
      .setName("seed").setDescription("Seed for a newly generated world").setMaxLength(128))
    .addIntegerOption((option) => option
      .setName("max_players").setDescription("Maximum players").setMinValue(1).setMaxValue(1000))
    .addIntegerOption((option) => option
      .setName("view_distance").setDescription("View distance in chunks").setMinValue(2).setMaxValue(32))
    .addBooleanOption((option) => option
      .setName("whitelist").setDescription("Enable the Minecraft whitelist"))
    .addIntegerOption((option) => option
      .setName("ram").setDescription("Maximum Java heap in GiB").setMinValue(1).setMaxValue(256));
}

export async function setupInstallation(
  interaction: ChatInputCommandInteraction,
  config: IConfigService,
  installer: InstallerService,
  versions: VersionService,
  software?: SoftwareService,
  serverDirectory?: () => string
): Promise<void> {
  const options = interaction.options;
  const platform = (options.getString("type") ?? "paper") as ServerInstallOptions["platform"];
  const requestedVersion = options.getString("version", true).trim();
  const seed = options.getString("seed") ?? undefined;
  if (!/^(latest|[0-9][a-zA-Z0-9.-]*)$/.test(requestedVersion) || (seed && /[\r\n\\]/.test(seed))) {
    await interaction.editReply("Enter a Minecraft version such as 1.21.1 or latest and a single-line seed without backslashes.");
    return;
  }

  try {
    const configured = config.getBotConfig().installed_platform;
    if (configured && configured !== platform) {
      await interaction.editReply("Changing loaders in-place is disabled. Install to a separate empty server directory.");
      return;
    }
    if (serverDirectory && platform !== "forge" && platform !== "neoforge") await assertJarOnlyAllowed(serverDirectory());
    if (requestedVersion === "latest" && (platform === "forge" || platform === "neoforge")) {
      await interaction.editReply("Use explicit version 1.21.1 for the pinned Forge or NeoForge installer.");
      return;
    }
    await interaction.editReply("Resolving Minecraft server download…");
    const version = requestedVersion === "latest"
      ? (await versions.getVersions(platform, 1))[0]
      : requestedVersion;
    const url = version ? await versions.getDownloadUrl(platform, version) : null;
    if (!version || !url) {
      await interaction.editReply("No server download is available for that platform and version.");
      return;
    }

    await interaction.editReply(`Installing ${platform} ${version}…`);
    const installOptions: ServerInstallOptions = {
      platform,
      version,
      seed,
      difficulty: (options.getString("difficulty") ?? undefined) as ServerInstallOptions["difficulty"],
      maxPlayers: options.getInteger("max_players") ?? undefined,
      viewDistance: options.getInteger("view_distance") ?? undefined,
      whiteList: options.getBoolean("whitelist") ?? undefined
    };

    if (platform === "forge" || platform === "neoforge") {
      await installer.installServer(url, installOptions);
    } else if (software && serverDirectory) {
      // Same staged path as the dashboard: nothing replaces server.jar unless the
      // download verified as a jar, and the previous jar is kept.
      const directory = serverDirectory();
      const result = await software.install(version, {
        serverDirectory: directory,
        rollbackDirectory: path.join(directory, "software-rollback"),
        download: async (_target, destination) => downloadToFile(url, destination)
      });
      if (!result.success) {
        await interaction.editReply(`Installation failed. ${result.message}`);
        return;
      }
      await installer.acceptEula();
      await installer.configureServerProperties(installOptions);
    } else {
      await installer.installServer(url, installOptions);
    }

    await config.updateBotConfig((draft) => {
      draft.installed_version = version;
      draft.installed_platform = platform;
    });
    const ram = options.getInteger("ram");
    if (ram !== null) {
      await config.updateUserConfig((draft) => {
        draft.java_ram_max = `${ram}G`;
        draft.java_ram_min = `${Math.max(1, Math.floor(ram / 2))}G`;
      });
    }

    await interaction.editReply(`Installed ${platform} ${version}. Use /start when you are ready.`);
  } catch (error) {
    await interaction.editReply(`Installation failed. ${error instanceof Error ? error.message : String(error)}`);
  }
}
