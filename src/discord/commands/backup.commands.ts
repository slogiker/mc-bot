import { SlashCommandBuilder, EmbedBuilder, AttachmentBuilder } from "discord.js";
import { CommandModule } from "./types";
import { BackupService } from "../../backups/backup.service";

export function createBackupCommands(backupService: BackupService): CommandModule[] {
  const backupCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("backup")
      .setDescription("Create a world backup")
      .addStringOption((opt) =>
        opt.setName("name").setDescription("Custom backup name tag (optional)").setRequired(false)
      ),
    roleLevel: "mod",
    async execute(interaction) {
      await interaction.deferReply();
      const customName = interaction.options.getString("name") || undefined;
      const res = await backupService.createBackup(customName);

      if (res.success) {
        const sizeMb = ((res.sizeAfterBytes || 0) / (1024 * 1024)).toFixed(2);
        await interaction.editReply(
          `✅ Backup created successfully!\n` +
          `• **File:** \`${res.filename}\`\n` +
          `• **Size:** ${sizeMb} MB`
        );
      } else {
        await interaction.editReply(`❌ **Backup failed:** ${res.error}`);
      }
    }
  };

  const backupListCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("backup_list")
      .setDescription("List available world backups"),
    roleLevel: "mod",
    async execute(interaction) {
      await interaction.deferReply();
      const backups = await backupService.listBackups();

      if (backups.length === 0) {
        await interaction.editReply("ℹ️ No backups found on disk.");
        return;
      }

      const recent = backups.slice(0, 15);
      const lines = recent.map((b) => {
        const sizeMb = (b.sizeBytes / (1024 * 1024)).toFixed(2);
        const tag = b.type === "custom" ? "[custom]" : "[auto]";
        return `• \`${b.filename}\` (${sizeMb} MB) ${tag}`;
      });

      const embed = new EmbedBuilder()
        .setTitle("💾 Available Backups")
        .setColor(0x5865f2)
        .setDescription(lines.join("\n"))
        .setFooter({ text: `Showing ${recent.length} of ${backups.length} total backups` });

      await interaction.editReply({ embeds: [embed] });
    }
  };

  const backupDownloadCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("backup_download")
      .setDescription("Download or retrieve a backup archive")
      .addStringOption((opt) =>
        opt.setName("filename").setDescription("Exact filename of the backup").setRequired(true)
      ),
    roleLevel: "admin",
    async execute(interaction) {
      await interaction.deferReply({ ephemeral: true });
      const filename = interaction.options.getString("filename", true);
      const filePath = await backupService.getBackupFilePath(filename);

      if (!filePath) {
        await interaction.editReply(`❌ Backup \`${filename}\` not found.`);
        return;
      }

      try {
        const attachment = new AttachmentBuilder(filePath, { name: filename });
        await interaction.editReply({
          content: `📦 Here is your backup: \`${filename}\``,
          files: [attachment]
        });
      } catch (err: any) {
        await interaction.editReply(
          `⚠️ Could not upload file directly (likely exceeds Discord size limits): ${err.message}\n` +
          `File location on server: \`${filePath}\``
        );
      }
    }
  };

  return [backupCmd, backupListCmd, backupDownloadCmd];
}
