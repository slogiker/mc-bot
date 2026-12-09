import { z } from "zod";
import { TelemetryObjectivesSchema, UserConfig } from "../config";

const clockTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Use a time from 00:00 to 23:59.");
const heapSize = z.string().regex(/^[1-9]\d{0,6}[GM]$/, "Use a positive heap size such as 4G or 2048M.");

export const dashboardSettings = z.object({
  java_ram_min: heapSize,
  java_ram_max: heapSize,
  backup_time: clockTime,
  restart_time: clockTime,
  backup_keep_days: z.number().int().min(1).max(365),
  custom_ip: z.string().trim().min(1).max(255).nullable(),
  telemetry_objectives: TelemetryObjectivesSchema
}).strict();

export function readDashboardSettings(config: Readonly<UserConfig>): z.infer<typeof dashboardSettings> {
  const { java_ram_min, java_ram_max, backup_time, restart_time, backup_keep_days, custom_ip, telemetry_objectives } = config;
  return { java_ram_min, java_ram_max, backup_time, restart_time, backup_keep_days, custom_ip, telemetry_objectives: telemetry_objectives ?? {} };
}
