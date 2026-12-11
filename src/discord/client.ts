import {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  ActivityType,
  Interaction,
  EmbedBuilder,
  TextChannel
} from "discord.js";
import path from "path";
import { logger } from "../core/logger";
import { IConfigService } from "../config";
import { MinecraftService } from "../minecraft/minecraft.service";
import { IRconService } from "../minecraft/rcon.service";
import { PermissionManager } from "./permissions";
import { ControlPanelComponent } from "./components/control-panel";
import { CommandModule } from "./commands/types";
import { createControlCommands } from "./commands/control.commands";
import { createInfoCommands } from "./commands/info.commands";
import { createBackupCommands } from "./commands/backup.commands";
import { createLogsCommand } from "./commands/logs.commands";
import type { LogDispatcher } from "../minecraft/log-dispatcher";
import { createAdminCommands } from "./commands/admin.commands";
import { createLinkCommands } from "./commands/link.commands";
import { createModsCommands } from "./commands/mods.commands";
import { ModerationService } from "../minecraft/moderation.service";
import { createEventCommands } from "./commands/events.commands";
import { createSettingsCommands } from "./commands/settings.commands";
import { createSetupCommands } from "./commands/setup.commands";
import { SoftwareService } from "../integrations/software.service";
import { createHelpCommands } from "./commands/help.commands";
import { BackupService } from "../backups/backup.service";
import { LinkService } from "../security/link.service";
import { JoinGuardService, ICollisionNotifier } from "../security/join-guard.service";
import { MojangService } from "../integrations/mojang.service";
import { ModrinthService } from "../integrations/modrinth.service";
import { PlayitService } from "../integrations/playit.service";
import { InstallerService } from "../integrations/installer.service";
import { VersionService } from "../integrations/version.service";
import { PlayerStatsService } from "../minecraft/stats.service";

export interface DiscordBotServices {
  configService: IConfigService;
  minecraftService: MinecraftService;
  rconService: IRconService;
  backupService: BackupService;
  linkService: LinkService;
  joinGuardService: JoinGuardService;
  mojangService: MojangService;
  modrinthService: ModrinthService;
  playitService?: PlayitService;
  installerService?: InstallerService;
  versionService?: VersionService;
  softwareService?: SoftwareService;
  playerStatsService?: PlayerStatsService;
  logDispatcher?: LogDispatcher;
  moderation?: ModerationService;
  serverDirectory?: () => string;
}

export class DiscordBot implements ICollisionNotifier {
  private client: Client;
  private permissionManager: PermissionManager;
  private controlPanel: ControlPanelComponent;
  private commands: Map<string, CommandModule> = new Map();
  private presenceInterval: NodeJS.Timeout | null = null;
  private isReady = false;

  constructor(private readonly services: DiscordBotServices) {
    this.client = new Client({
      intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.MessageContent
      ]
    });

    this.permissionManager = new PermissionManager(services.configService);
    this.controlPanel = new ControlPanelComponent(
      services.minecraftService,
      this.permissionManager,
      services.configService,
      services.playitService
    );

    this.registerCommands();
    this.setupEventHandlers();
  }

  public getClient(): Client {
    return this.client;
  }

  public get ready(): boolean {
    return this.isReady;
  }

  private registerCommands(): void {
    const directory = this.services.serverDirectory ?? (() => path.resolve(this.services.configService.getBotConfig().server_directory));
    const list: CommandModule[] = [
      ...createControlCommands(this.services.minecraftService, this.controlPanel, this.services.configService),
      ...createInfoCommands(
        this.services.minecraftService,
        this.services.rconService,
        this.services.configService,
        this.services.playitService,
        this.services.playerStatsService,
        this.services.linkService
      ),
      ...createBackupCommands(this.services.backupService),
      ...(this.services.logDispatcher ? [createLogsCommand(this.services.logDispatcher)] : []),
      ...createAdminCommands(
        this.services.minecraftService,
        this.services.rconService,
        this.services.configService,
        () => this.syncCommands(),
        this.services.moderation
      ),
      ...createLinkCommands(this.services.linkService, this.services.joinGuardService, this.services.mojangService),
      ...createModsCommands(this.services.modrinthService, this.services.configService, this.services.versionService, directory),
      ...createSettingsCommands(this.services.configService),
      ...createEventCommands(),
      ...createSetupCommands(
        this.services.configService,
        this.services.installerService,
        this.services.versionService,
        () => this.services.minecraftService.isRunning(),
        this.services.softwareService,
        directory
      )
    ];

    const mainCommands = new Set(["start", "stop", "restart", "status", "info", "players"]);
    const available = process.env.DISCORD_FULL_COMMANDS === "true"
      ? list
      : list.filter((command) => mainCommands.has(command.data.name));
    const helpCommands = createHelpCommands(this.permissionManager, available);

    for (const cmd of [...available, ...helpCommands]) {
      this.commands.set(cmd.data.name, cmd);
    }
  }

  private setupEventHandlers(): void {
    this.client.on("ready", async () => {
      this.isReady = true;
      logger.info(`Discord: Logged in as ${this.client.user?.tag} (ID: ${this.client.user?.id})`);

      await this.syncCommands();
      this.startPresenceLoop();
    });

    this.client.on("interactionCreate", async (interaction: Interaction) => {
      try {
        if (interaction.isChatInputCommand()) {
          await this.handleSlashCommand(interaction);
        } else if (interaction.isButton() && this.commands.has("control")) {
          await this.controlPanel.handleButton(interaction);
        }
      } catch (err) {
        logger.error("Discord: Unhandled error in interaction handler:", err);
      }
    });
  }

  private async handleSlashCommand(interaction: any): Promise<void> {
    const cmdName = interaction.commandName;
    const command = this.commands.get(cmdName);

    if (!command) {
      logger.warn(`Discord: Command /${cmdName} not found in registry`);
      await interaction.reply({ content: `❌ Unknown command /${cmdName}.`, ephemeral: true });
      return;
    }

    const channelCheck = this.permissionManager.isChannelAllowed(interaction);
    if (!channelCheck.allowed) {
      await interaction.reply({ content: channelCheck.reason!, ephemeral: true });
      return;
    }

    if (!this.permissionManager.hasRole(interaction, command.roleLevel)) {
      await interaction.reply({
        content: "❌ You don't have permission to use this command.",
        ephemeral: true
      });
      return;
    }

    try {
      await command.execute(interaction);
    } catch (err: any) {
      logger.error(`Discord: Error executing /${cmdName}:`, err);

      try {
        const errorMsg = "❌ An unexpected error occurred while executing the command.";
        if (interaction.deferred || interaction.replied) {
          await interaction.editReply(errorMsg);
        } else {
          await interaction.reply({ content: errorMsg, ephemeral: true });
        }
      } catch (replyErr) {
        logger.error("Discord: Failed to send error reply to user:", replyErr);
      }

      await this.sendDebugError(interaction, err);
    }
  }

  private async sendDebugError(interaction: any, err: Error): Promise<void> {
    const debugChannelId = this.services.configService.getBotConfig().debug_channel_id;
    if (!debugChannelId) return;

    try {
      const channel = await this.client.channels.fetch(debugChannelId);
      if (channel && channel.isTextBased()) {
        const embed = new EmbedBuilder()
          .setTitle("🚨 Command Execution Error")
          .setColor(0xed4245)
          .addFields(
            { name: "Command", value: `/${interaction.commandName}`, inline: true },
            { name: "User", value: `${interaction.user.tag} (${interaction.user.id})`, inline: true },
            { name: "Error", value: `\`\`\`\n${err.message || String(err)}\n\`\`\``, inline: false }
          )
          .setTimestamp();

        await (channel as TextChannel).send({ embeds: [embed] });
      }
    } catch (debugErr) {
      logger.error("Discord: Failed to report error to debug channel:", debugErr);
    }
  }

  public async syncCommands(guildId?: string): Promise<void> {
    const token = this.client.token || this.services.configService.getEnvConfig().botToken;
    if (!token || !this.client.user) {
      logger.warn("Discord: Cannot sync commands without token or client user");
      return;
    }

    const rest = new REST({ version: "10" }).setToken(token);
    const body = Array.from(this.commands.values()).map((c) => c.data.toJSON());

    try {
      const targetGuildId = guildId || this.services.configService.getBotConfig().guild_id;

      if (targetGuildId) {
        logger.info(`Discord: Syncing ${body.length} commands to guild ${targetGuildId}...`);
        await rest.put(Routes.applicationGuildCommands(this.client.user.id, targetGuildId), { body });
        if (process.env.DISCORD_FULL_COMMANDS !== "true" && !guildId) {
          await rest.put(Routes.applicationCommands(this.client.user.id), { body: [] });
        }
        logger.info("Discord: Guild commands synced successfully.");
      } else {
        logger.info(`Discord: Syncing ${body.length} global commands...`);
        await rest.put(Routes.applicationCommands(this.client.user.id), { body });
        logger.info("Discord: Global commands synced successfully.");
      }
    } catch (err) {
      logger.error("Discord: Error syncing application commands:", err);
      throw err;
    }
  }

  private startPresenceLoop(): void {
    if (this.presenceInterval) {
      clearInterval(this.presenceInterval);
    }

    const update = async () => {
      try {
        if (!this.client.user) return;
        const isOnline = await this.services.minecraftService.isRunning();

        if (isOnline) {
          const listRes = await this.services.rconService.sendCommand("list");
          const statusText = listRes.success ? "Minecraft: Online" : "Minecraft: Starting...";
          this.client.user.setPresence({
            activities: [{ name: statusText, type: ActivityType.Playing }],
            status: "online"
          });
        } else {
          this.client.user.setPresence({
            activities: [{ name: "Minecraft: Offline", type: ActivityType.Playing }],
            status: "dnd"
          });
        }
      } catch (err) {
        logger.debug("Discord: Presence update tick error:", err);
      }
    };

    void update();
    this.presenceInterval = setInterval(update, 30_000);
  }

  public async sendCollisionAlert(discordId: string, mcUsername: string): Promise<void> {
    try {
      const user = await this.client.users.fetch(discordId);
      if (user) {
        const embed = new EmbedBuilder()
          .setTitle("Poskus laznega predstavljanja!")
          .setColor(0xed4245)
          .setDescription(
            `Nekdo se je prilogiral na streznik kot **${mcUsername}** medtem ko si bil ti v igri in te je kicknil.\n\n` +
            `Tvoj racun ima odprt **30-minutni dostop**: reconnectaj se takoj.\n\n` +
            `Ce nisi ti, sporoci administratorju.`
          )
          .setTimestamp();

        await user.send({ embeds: [embed] });
        logger.info(`Discord: Collision alert DM sent to user ${discordId}`);
      }
    } catch (err) {
      logger.error(`Discord: Failed to send collision alert DM to user ${discordId}:`, err);
    }
  }

  public async start(token: string): Promise<void> {
    logger.info("Discord: Logging in to Discord gateway...");
    await this.client.login(token);
  }

  public async stop(): Promise<void> {
    if (this.presenceInterval) {
      clearInterval(this.presenceInterval);
      this.presenceInterval = null;
    }
    if (this.client) {
      logger.info("Discord: Destroying client session...");
      await this.client.destroy();
    }
    this.isReady = false;
  }
}
