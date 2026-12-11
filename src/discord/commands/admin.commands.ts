import { ModerationAction, ModerationService } from "../../minecraft/moderation.service";
import { SlashCommandBuilder } from "discord.js";
import { CommandModule } from "./types";
import { MinecraftService } from "../../minecraft/minecraft.service";
import { IRconService } from "../../minecraft/rcon.service";
import { IConfigService, UserConfig } from "../../config/types";

export function createAdminCommands(
  minecraftService: MinecraftService,
  rconService: IRconService,
  configService: IConfigService,
  syncCallback?: () => Promise<void>,
  moderation?: ModerationService
): CommandModule[] {
  const cmdCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("cmd")
      .setDescription("Execute a command in the Minecraft console")
      .addStringOption((opt) =>
        opt.setName("command").setDescription("Minecraft console command to run").setRequired(true)
      ),
    roleLevel: "admin",
    async execute(interaction) {
      await interaction.deferReply();
      const command = interaction.options.getString("command", true);
      const isOnline = await minecraftService.isRunning();

      if (isOnline) {
        const res = await rconService.sendCommand(command);
        if (res.success) {
          const out = res.response || "(No output from server)";
          await interaction.editReply(`💻 **Console Output:**\n\`\`\`\n${out}\n\`\`\``);
        } else {
          // Fallback to tmux sendCommand
          await minecraftService.sendCommand(command);
          await interaction.editReply(
            `⚠️ RCON failed (${res.error}), command sent via server process console: \`${command}\``
          );
        }
      } else {
        await interaction.editReply("❌ Cannot execute command: Minecraft server is offline.");
      }
    }
  };

  const syncCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("sync")
      .setDescription("Manually synchronize slash commands with Discord"),
    roleLevel: "admin",
    async execute(interaction) {
      await interaction.deferReply({ ephemeral: true });
      if (syncCallback) {
        try {
          await syncCallback();
          await interaction.editReply("✅ Commands successfully synced with Discord.");
        } catch (err: any) {
          await interaction.editReply(`❌ Failed to sync commands: ${err.message}`);
        }
      } else {
        await interaction.editReply("ℹ️ Command sync is already handled automatically.");
      }
    }
  };

  const reloadConfigCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("reload_config")
      .setDescription("Reload configuration files from disk"),
    roleLevel: "admin",
    async execute(interaction) {
      await interaction.deferReply({ ephemeral: true });
      try {
        await configService.reload();
        await interaction.editReply("✅ Configuration reloaded successfully from disk.");
      } catch (err: any) {
        await interaction.editReply(`❌ Failed to reload configuration: ${err.message}`);
      }
    }
  };

  const quickActions: Array<[string, ModerationAction, string]> = [
    ["whitelist_add", "whitelist-add", "Add a player to the Minecraft whitelist"],
    ["whitelist_remove", "whitelist-remove", "Remove a player from the Minecraft whitelist"],
    ["kick", "kick", "Kick a connected Minecraft player"]
  ];
  const moderationCommands: CommandModule[] = quickActions.map(([name, action, description]) => ({
    data: new SlashCommandBuilder().setName(name).setDescription(description)
      .addStringOption((opt) => opt.setName("player").setDescription("Minecraft username").setRequired(true)),
    roleLevel: "mod",
    async execute(interaction) {
      await interaction.deferReply({ ephemeral: true });
      if (!moderation || !await minecraftService.isRunning()) {
        await interaction.editReply("Moderation needs a running Minecraft server."); return;
      }
      try {
        const result = await moderation.execute({ action, player: interaction.options.getString("player", true) }, "discord:" + interaction.user.id);
        await interaction.editReply({ content: (result.transportSuccess ? result.response.slice(0, 1700) || "Minecraft replied without output." : "No reliable response; verify the result before retrying."), allowedMentions: { parse: [] } });
      } catch (error) {
        await interaction.editReply(error instanceof Error ? error.message : "Moderation failed.");
      }
    }
  }));

  const setIpCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("set_ip")
      .setDescription("Update custom server connection IP")
      .addStringOption((opt) =>
        opt.setName("ip").setDescription("Public server address (e.g. mc.example.com)").setRequired(true)
      ),
    roleLevel: "admin",
    async execute(interaction) {
      await interaction.deferReply({ ephemeral: true });
      const newIp = interaction.options.getString("ip", true);
      await configService.updateUserConfig((draft: UserConfig) => {
        draft.custom_ip = newIp;
      });
      await interaction.editReply(`✅ Server IP updated to \`${newIp}\`.`);
    }
  };

  return [cmdCmd, syncCmd, reloadConfigCmd, ...moderationCommands, setIpCmd];
}
