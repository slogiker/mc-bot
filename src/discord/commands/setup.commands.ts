import { SlashCommandBuilder } from "discord.js";
import { CommandModule } from "./types";
import { IConfigService } from "../../config/types";
import { InstallerService } from "../../integrations/installer.service";
import { VersionService } from "../../integrations/version.service";
import { SoftwareService } from "../../integrations/software.service";
import { setupChannels } from "../setup/channels";
import { addInstallOptions, setupInstallation } from "../setup/installation";

export function createSetupCommands(
  configService: IConfigService,
  installerService?: InstallerService,
  versionService?: VersionService,
  isServerRunning?: () => Promise<boolean>,
  softwareService?: SoftwareService,
  serverDirectory?: () => string
): CommandModule[] {
  return [{
    data: new SlashCommandBuilder()
      .setName("setup")
      .setDescription("Configure Discord channels or install Minecraft")
      .addSubcommand((sub) =>
        sub.setName("channels").setDescription("Configure Minecraft channels and roles")
      )
      .addSubcommand(addInstallOptions),
    roleLevel: "admin",
    async execute(interaction) {
      await interaction.deferReply({ ephemeral: true });
      const guild = interaction.guild;
      if (!guild) {
        await interaction.editReply("Run this command from the Discord server.");
        return;
      }

      if (interaction.options.getSubcommand() === "channels") {
        await setupChannels(interaction, guild, configService);
        return;
      }

      if (!installerService || !versionService) {
        await interaction.editReply("Installer services are unavailable.");
        return;
      }

      if (await isServerRunning?.()) {
        await interaction.editReply("Stop Minecraft before installing server software.");
        return;
      }

      await setupInstallation(interaction, configService, installerService, versionService, softwareService, serverDirectory);
    }
  }];
}
