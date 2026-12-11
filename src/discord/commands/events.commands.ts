import { GuildScheduledEventEntityType, GuildScheduledEventPrivacyLevel, GuildScheduledEventStatus, SlashCommandBuilder } from "discord.js";
import { CommandModule } from "./types";

// Unlike the old config-backed cog, these are Discord scheduled events. There is
// no automatic import of legacy events, custom 24h/1h channel reminders, or
// mention field/pings. Discord controls its own interested-user notifications.
// Creation now requires an end time and a location; deletion uses the event ID.
function parseTimestamp(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute, second = "00", zone] = match;
  const y = Number(year), m = Number(month), d = Number(day), h = Number(hour), min = Number(minute), sec = Number(second);
  const check = new Date(0);
  check.setUTCFullYear(y, m - 1, d);
  check.setUTCHours(h, min, sec, 0);
  if (m < 1 || m > 12 || d < 1 || h > 23 || min > 59 || sec > 59 || check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  if (zone !== "Z" && (Number(zone!.slice(1, 3)) > 23 || Number(zone!.slice(4, 6)) > 59)) return null;
  const result = new Date(value);
  return Number.isNaN(result.getTime()) ? null : result;
}

export function createEventCommands(): CommandModule[] {
  const create: CommandModule = {
    data: new SlashCommandBuilder().setName("event_create").setDescription("Create a Discord scheduled event").setDMPermission(false)
      .addStringOption(o => o.setName("name").setDescription("Event name").setRequired(true).setMinLength(1).setMaxLength(100))
      .addStringOption(o => o.setName("start").setDescription("Start: YYYY-MM-DDTHH:MMZ or with UTC offset").setRequired(true))
      .addStringOption(o => o.setName("end").setDescription("End: YYYY-MM-DDTHH:MMZ or with UTC offset").setRequired(true))
      .addStringOption(o => o.setName("location").setDescription("External event location").setRequired(true).setMinLength(1).setMaxLength(100))
      .addStringOption(o => o.setName("description").setDescription("Event description").setMaxLength(1000)),
    roleLevel: "admin",
    async execute(interaction) {
      if (!interaction.guild) { await interaction.reply({ content: "Events require a server.", ephemeral: true }); return; }
      const start = parseTimestamp(interaction.options.getString("start", true));
      const end = parseTimestamp(interaction.options.getString("end", true));
      if (!start || !end) { await interaction.reply({ content: "Use valid ISO timestamps with an explicit timezone, e.g. 2099-01-02T18:00Z.", ephemeral: true }); return; }
      if (start.getTime() <= Date.now() || end.getTime() <= start.getTime()) { await interaction.reply({ content: "Start must be in the future and end must be after start.", ephemeral: true }); return; }
      const name = interaction.options.getString("name", true).trim();
      const location = interaction.options.getString("location", true).trim();
      if (!name || !location) { await interaction.reply({ content: "Name and location cannot be blank.", ephemeral: true }); return; }
      await interaction.deferReply({ ephemeral: true });
      try {
        const event = await interaction.guild.scheduledEvents.create({ name, scheduledStartTime: start, scheduledEndTime: end, privacyLevel: GuildScheduledEventPrivacyLevel.GuildOnly, entityType: GuildScheduledEventEntityType.External, entityMetadata: { location }, description: interaction.options.getString("description") ?? undefined });
        await interaction.editReply(`✅ Event created. ID: \`${event.id}\``);
      } catch { await interaction.editReply("❌ Could not create the event. Check the bot's Manage Events permission and event details."); }
    }
  };
  const list: CommandModule = {
    data: new SlashCommandBuilder().setName("event_list").setDescription("List upcoming Discord events").setDMPermission(false),
    roleLevel: "anyone",
    async execute(interaction) {
      if (!interaction.guild) { await interaction.reply({ content: "Events require a server.", ephemeral: true }); return; }
      await interaction.deferReply({ ephemeral: true });
      try {
        const events = await interaction.guild.scheduledEvents.fetch();
        const upcoming = [...events.values()].filter(e => e.status === GuildScheduledEventStatus.Scheduled && e.scheduledStartTimestamp !== null && e.scheduledStartTimestamp > Date.now()).sort((a, b) => a.scheduledStartTimestamp! - b.scheduledStartTimestamp!);
        const lines = upcoming.map(e => `• ${e.name.replace(/[\r\n]/g, " ")} — <t:${Math.floor(e.scheduledStartTimestamp! / 1000)}:F> — ID: \`${e.id}\``);
        let text = "📅 Upcoming events:\n";
        let shown = 0;
        for (const line of lines) { if (text.length + line.length + 1 > 1850) break; text += `${line}\n`; shown++; }
        if (!shown) text = lines.length ? "Events are too long to display." : "📅 No upcoming events.";
        else if (shown < lines.length) text += `… ${lines.length - shown} more events not shown.`;
        await interaction.editReply({ content: text, allowedMentions: { parse: [] } });
      } catch { await interaction.editReply("❌ Could not list events. Check the bot's permissions."); }
    }
  };
  const remove: CommandModule = {
    data: new SlashCommandBuilder().setName("event_delete").setDescription("Delete a Discord event by ID").setDMPermission(false)
      .addStringOption(o => o.setName("id").setDescription("Stable event ID from event_list").setRequired(true)),
    roleLevel: "admin",
    async execute(interaction) {
      if (!interaction.guild) { await interaction.reply({ content: "Events require a server.", ephemeral: true }); return; }
      const id = interaction.options.getString("id", true);
      if (!/^\d{17,20}$/.test(id)) { await interaction.reply({ content: "Provide a valid event ID, not a list index.", ephemeral: true }); return; }
      await interaction.deferReply({ ephemeral: true });
      try { await interaction.guild.scheduledEvents.delete(id); await interaction.editReply(`🗑️ Deleted event \`${id}\`.`); }
      catch { await interaction.editReply("❌ Could not delete that event. Check its ID and the bot's Manage Events permission."); }
    }
  };
  return [create, list, remove];
}
