import { z } from "zod";
import {
  UserConfigSchema,
  BotConfigSchema,
  EnvConfigSchema,
} from "./schemas";

export type UserConfig = z.infer<typeof UserConfigSchema>;
export type BotConfig = z.infer<typeof BotConfigSchema>;
export type EnvConfig = z.infer<typeof EnvConfigSchema>;

export interface IConfigService {
  getUserConfig(): Readonly<UserConfig>;
  getBotConfig(): Readonly<BotConfig>;
  getEnvConfig(): Readonly<EnvConfig>;

  updateUserConfig(updater: (draft: UserConfig) => void | UserConfig): Promise<void>;
  updateBotConfig(updater: (draft: BotConfig) => void | BotConfig): Promise<void>;

  reload(): Promise<void>;
  isSimulationMode(): boolean;
  setSimulationMode(enabled: boolean): void;

  getWorldFolder(): Promise<string>;
  isOnlineMode(): Promise<boolean>;
  isWhitelistEnabled(): Promise<boolean>;

  resolveRolePermissions(roles: Array<{ id: string; name: string }>, defaultRoleId: string): Record<string, string[]>;
}
