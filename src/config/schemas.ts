import { z } from "zod";

// Helper to convert RAM string ("2G", "2048M") to MB for comparison
export function ramToMb(ramStr: string): number {
  const match = ramStr.match(/^(\d+)([MG])$/);
  if (!match || !match[1] || !match[2]) {
    return 0;
  }
  const val = parseInt(match[1], 10);
  const unit = match[2];
  return unit === "G" ? val * 1024 : val;
}

export const DEFAULT_PERMISSIONS: Record<string, string[]> = {
  Owner: [
    "cmd", "sync", "bot_restart", "start", "stop", "restart",
    "control", "backup", "backup_list", "backup_download",
    "logs", "whitelist_add", "set_spawn", "status", "players",
    "seed", "version", "info", "mods", "stats", "help",
    "event_manage", "event_list", "trigger_admin", "trigger_list",
    "reload_config", "admin", "server_info", "uptime",
  ],
  "MC Admin": [
    "start", "stop", "restart", "cmd", "backup", "backup_list",
    "reload_config", "bot_restart", "logs", "whitelist_add", "seed",
    "players", "stats", "version", "server_info", "mods", "help",
    "sync", "status", "uptime",
  ],
  "MC Player": [
    "status", "start", "players", "stop", "restart",
    "logs", "whitelist_add", "seed", "version",
    "server_info", "mods", "stats", "help", "uptime",
  ],
  "@everyone": [
    "status", "help", "players", "seed", "server_info", "mods",
    "stats", "uptime", "link", "verify", "unlink", "linked",
  ],
};

const objectiveName = z.string().regex(/^[A-Za-z0-9._+-]{1,16}$/);
export const TelemetryObjectivesSchema = z.object({
  deaths: objectiveName.optional(),
  totalKills: objectiveName.optional(),
  playTimeTicks: objectiveName.optional()
}).strict();

export const UserConfigSchema = z
  .object({
    java_ram_min: z
      .string()
      .regex(/^\d+[MG]$/, "java_ram_min must match pattern like '2G' or '2048M'")
      .default("2G"),
    java_ram_max: z
      .string()
      .regex(/^\d+[MG]$/, "java_ram_max must match pattern like '4G' or '4096M'")
      .default("4G"),
    java_version: z.union([z.string(), z.number()]).default("auto"),
    backup_time: z
      .string()
      .regex(/^\d{2}:\d{2}$/, "backup_time must be HH:MM format (e.g. '03:00')")
      .default("03:00"),
    backup_keep_days: z
      .number()
      .int()
      .min(1, "backup_keep_days must be at least 1")
      .max(365, "backup_keep_days must be at most 365")
      .default(7),
    restart_time: z
      .string()
      .regex(/^\d{2}:\d{2}$/, "restart_time must be HH:MM format (e.g. '04:00')")
      .default("04:00"),
    max_auto_restarts: z
      .number()
      .int()
      .min(0)
      .max(10)
      .default(3),
    startup_timeout: z
      .number()
      .int()
      .min(30)
      .max(1200)
      .default(300),
    timezone: z.string().default("auto"),
    custom_ip: z.string().nullable().optional().default(null),
    telemetry_objectives: TelemetryObjectivesSchema.default({}),
    log_blacklist: z.array(z.string()).default([]),
    triggers: z.record(z.string()).default({}),
    permissions: z.record(z.array(z.string())).default(DEFAULT_PERMISSIONS),
  })
  .refine(
    (data) => {
      const minMb = ramToMb(data.java_ram_min);
      const maxMb = ramToMb(data.java_ram_max);
      return minMb <= maxMb;
    },
    {
      message: "java_ram_min must be <= java_ram_max",
      path: ["java_ram_min"],
    }
  );

export const BotConfigSchema = z.object({
  server_directory: z.string().default("./mc-server"),
  guild_id: z.string().nullable().default(null),
  command_channel_id: z.string().nullable().default(null),
  log_channel_id: z.string().nullable().default(null),
  debug_channel_id: z.string().nullable().default(null),
  info_channel_id: z.string().nullable().default(null),
  backup_channel_id: z.string().nullable().default(null),
  owner_role_id: z.string().nullable().default(null),
  admin_role_id: z.string().nullable().default(null),
  player_role_id: z.string().nullable().default(null),
  owner_id: z.string().nullable().default(null),
  control_panel_message_id: z.string().nullable().default(null),
  spawn_x: z.number().nullable().default(null),
  spawn_y: z.number().nullable().default(null),
  spawn_z: z.number().nullable().default(null),
  online_players: z.array(z.string()).default([]),
  economy: z.record(z.number()).default({}),
  events: z.array(z.record(z.unknown())).default([]),
  mappings: z.record(z.string()).default({}),
  update_restart_pending: z.enum(["restart", "update"]).nullish(),
  last_auto_backup: z.string().default(""),
  cached_seed: z.string().nullable().default(null),
  installed_version: z.string().nullable().default(null),
  installed_platform: z.string().nullable().default(null),
});

export const EnvConfigSchema = z.object({
  botToken: z.string().optional().default(""),
  rconPassword: z.string().optional().default(""),
  rconHost: z.string().default("127.0.0.1"),
  rconPort: z.number().int().default(25575),
  enablePlayit: z.boolean().default(true),
  playitSecretKey: z.string().optional(),
  puid: z.number().int().default(1000),
  pgid: z.number().int().default(1000),
  logLevel: z.enum(["DEBUG", "INFO", "WARN", "ERROR"]).default("INFO"),
});
