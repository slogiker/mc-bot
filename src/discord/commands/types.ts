import {
  ChatInputCommandInteraction,
  SlashCommandBuilder,
  SlashCommandOptionsOnlyBuilder,
  SlashCommandSubcommandsOnlyBuilder
} from "discord.js";
import { RoleLevel } from "../permissions";

export interface CommandModule {
  data:
    | SlashCommandBuilder
    | SlashCommandOptionsOnlyBuilder
    | SlashCommandSubcommandsOnlyBuilder
    | any;
  roleLevel: RoleLevel;
  execute(interaction: ChatInputCommandInteraction): Promise<void>;
}
