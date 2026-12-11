import { SlashCommandBuilder } from "discord.js";
import type { LogDispatcher } from "../../minecraft/log-dispatcher";
import type { CommandModule } from "./types";

function matches(line: string, filter: string): boolean {
  if (filter === "raw") return true;
  if (/RCON Client|issued server command: \/list\b/i.test(line)) return false;
  const chat = /<\w{1,16}> /.test(line);
  const errors = /\b(?:error|exception|warn|warning)\b/i.test(line);
  const joins = /joined the game|left the game|logged in with entity id/i.test(line);
  if (filter === "chat") return chat;
  if (filter === "errors") return errors;
  if (filter === "joins") return joins;
  return chat || errors || joins || /\bdied\b|was slain by|was blown up by/i.test(line);
}

export function createLogsCommand(logs: Pick<LogDispatcher, "getRecentLogs">): CommandModule {
  return {
    data: new SlashCommandBuilder()
      .setName("logs")
      .setDescription("Show recent Minecraft logs privately")
      .addStringOption((option) => option.setName("filter").setDescription("Which log entries to show")
        .addChoices(
          { name: "Default (filtered)", value: "default" },
          { name: "Chat", value: "chat" },
          { name: "Errors and warnings", value: "errors" },
          { name: "Joins and leaves", value: "joins" },
          { name: "All lines", value: "raw" }
        )),
    roleLevel: "admin",
    async execute(interaction) {
      await interaction.deferReply({ ephemeral: true });
      const filter = interaction.options.getString("filter") ?? "default";
      const lines = logs.getRecentLogs(200).filter((line) => matches(line, filter));
      const open = "```log\n";
      const close = "\n```";
      const limit = 2000 - open.length - close.length;
      const text = lines.join("\n").replace(/`/g, "ˋ");
      const excerpt = text.length > limit ? "…\n" + text.slice(-(limit - 2)).replace(/^[\uDC00-\uDFFF]/, "") : text;
      await interaction.editReply({
        content: open + (excerpt || "No logs found for this filter.") + close,
        allowedMentions: { parse: [] },
      });
    },
  };
}
