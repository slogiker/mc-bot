import { SlashCommandBuilder, EmbedBuilder } from "discord.js";
import { CommandModule } from "./types";
import { LinkService } from "../../security/link.service";
import { JoinGuardService } from "../../security/join-guard.service";
import { MojangService } from "../../integrations/mojang.service";

export function createLinkCommands(
  linkService: LinkService,
  joinGuardService: JoinGuardService,
  mojangService: MojangService
): CommandModule[] {
  const linkCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("link")
      .setDescription("Link your Discord account with your Minecraft username")
      .addStringOption((opt) =>
        opt.setName("username").setDescription("Your exact Minecraft username").setRequired(true)
      ),
    roleLevel: "anyone",
    async execute(interaction) {
      await interaction.deferReply({ ephemeral: true });
      const username = interaction.options.getString("username", true).trim();

      const existing = await linkService.getLinkByMC(username);
      if (existing && existing.discord_id !== interaction.user.id) {
        await interaction.editReply(
          `❌ Username **${username}** is already linked to another Discord account. Contact an administrator if this is an error.`
        );
        return;
      }

      const current = await linkService.getLinkByDiscord(interaction.user.id);
      let replacementNotice = "";
      if (current) {
        if (current.mc_username.toLowerCase() === username.toLowerCase()) {
          await interaction.editReply(`ℹ️ Your account is already linked to **${username}**.`);
          return;
        }
        replacementNotice = `\n*(Replaces previous link with **${current.mc_username}**)*`;
      }

      const isPremium = await mojangService.verifyPremiumAccount(username);
      await linkService.linkAccount(interaction.user.id, username, isPremium);

      const status = isPremium
        ? "Premium Mojang account detected: Verified automatically without kick code."
        : "Offline account detected: When joining after 30+ minutes away, you will see a 6-character code on your kick screen. Enter `/verify <code>` in this channel to verify.";

      await interaction.editReply(
        `✅ Successfully linked Discord to Minecraft username **${username}**.\n\n${status}${replacementNotice}`
      );
    }
  };

  const verifyCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("verify")
      .setDescription("Verify your identity with the 6-character code from your kick screen")
      .addStringOption((opt) =>
        opt.setName("code").setDescription("6-character verification code").setRequired(true)
      ),
    roleLevel: "anyone",
    async execute(interaction) {
      await interaction.deferReply({ ephemeral: true });
      const code = interaction.options.getString("code", true);
      const res = await joinGuardService.verifyCode(interaction.user.id, code);

      if (res.success) {
        await interaction.editReply(`✅ ${res.message}`);
      } else {
        await interaction.editReply(`❌ ${res.message}`);
      }
    }
  };

  const unlinkCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("unlink")
      .setDescription("Unlink your Discord account from Minecraft"),
    roleLevel: "anyone",
    async execute(interaction) {
      await interaction.deferReply({ ephemeral: true });
      const removed = await linkService.unlinkAccount(interaction.user.id);
      if (removed) {
        await interaction.editReply("✅ Your Minecraft link has been removed.");
      } else {
        await interaction.editReply("ℹ️ You do not have a linked Minecraft account.");
      }
    }
  };

  const unlinkAdminCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("unlink_admin")
      .setDescription("Unlink a user's Minecraft account")
      .addUserOption((opt) =>
        opt.setName("user").setDescription("The Discord user to unlink").setRequired(true)
      ),
    roleLevel: "admin",
    async execute(interaction) {
      await interaction.deferReply({ ephemeral: true });
      const targetUser = interaction.options.getUser("user", true);
      const removed = await linkService.unlinkAccount(targetUser.id);
      if (removed) {
        await interaction.editReply(`✅ Unlinked account for ${targetUser.tag}.`);
      } else {
        await interaction.editReply(`ℹ️ User ${targetUser.tag} has no linked account.`);
      }
    }
  };

  const linkedCmd: CommandModule = {
    data: new SlashCommandBuilder()
      .setName("linked")
      .setDescription("View currently linked accounts"),
    roleLevel: "mod",
    async execute(interaction) {
      await interaction.deferReply({ ephemeral: true });
      const all = await linkService.getAllLinks();
      const entries = Object.entries(all);

      if (entries.length === 0) {
        await interaction.editReply("ℹ️ No accounts are currently linked.");
        return;
      }

      const lines = entries.slice(0, 25).map(([dId, data]) => {
        const tag = data.is_premium ? "💎 [Premium]" : "👤 [Offline]";
        return `• <@${dId}> → **${data.mc_username}** ${tag}`;
      });

      const embed = new EmbedBuilder()
        .setTitle("🔗 Linked Minecraft Accounts")
        .setColor(0x5865f2)
        .setDescription(lines.join("\n"))
        .setFooter({ text: `Total linked: ${entries.length}` });

      await interaction.editReply({ embeds: [embed] });
    }
  };

  return [linkCmd, verifyCmd, unlinkCmd, unlinkAdminCmd, linkedCmd];
}
