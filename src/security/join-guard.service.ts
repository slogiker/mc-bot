import * as crypto from "node:crypto";
import { logger } from "../core/logger";
import { LinkService } from "./link.service";
import { IRconService } from "../minecraft/rcon.service";
import { IConfigService } from "../config";

export const CHALLENGE_TIMEOUT = 5 * 60; // 5 minutes
export const COOLDOWN_SECONDS = 60; // 60 seconds anti-spam
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;

export interface ActiveChallenge {
  discord_id: string;
  code: string;
  expires_at: number; // unix timestamp in seconds
}

export interface ICollisionNotifier {
  sendCollisionAlert(discordId: string, mcUsername: string): Promise<void>;
}

export class JoinGuardService {
  private activeChallenges: Map<string, ActiveChallenge> = new Map(); // mc_username.toLowerCase() -> challenge
  private kickCooldowns: Map<string, number> = new Map(); // mc_username.toLowerCase() -> unix timestamp in seconds
  private expiryTimers: Map<string, NodeJS.Timeout> = new Map();

  constructor(
    private readonly linkService: LinkService,
    private readonly rconService: IRconService,
    private readonly configService: IConfigService,
    private readonly collisionNotifier?: ICollisionNotifier
  ) {}

  public generateCode(): string {
    let result = "";
    const bytes = crypto.randomBytes(CODE_LENGTH);
    for (let i = 0; i < CODE_LENGTH; i++) {
      result += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
    }
    return result;
  }

  public async handlePlayerLogin(mcUsername: string, _mcUuid: string): Promise<void> {
    if (await this.configService.isOnlineMode()) {
      logger.info("JoinGuard: Server is in online-mode: bypassing login checks");
      return;
    }

    const key = mcUsername.toLowerCase();
    logger.info(`JoinGuard: login event for ${mcUsername}`);

    try {
      const link = await this.linkService.getLinkByMC(mcUsername);
      if (!link) {
        logger.warn(`JoinGuard: ${mcUsername} has no Discord link: kicking`);
        await this.kick(
          mcUsername,
          "Tvoj Minecraft racun ni povezan z Discordom. Pridruzis se Discord streznika in vtipkaj /link."
        );
        return;
      }

      if (await this.linkService.isWithinGrace(mcUsername)) {
        logger.info(`JoinGuard: ${mcUsername} is within grace window: allow`);
        return;
      }

      const now = Date.now() / 1000;
      const lastKick = this.kickCooldowns.get(key) ?? 0;
      if (now - lastKick < COOLDOWN_SECONDS) {
        logger.debug(`JoinGuard: ${mcUsername} on cooldown: kicking with existing challenge`);
        const existing = this.activeChallenges.get(key);
        const reason = existing
          ? `Verifikacija potrebna! Koda: ${existing.code} V Discordu vtipkaj v #commands: /verify ${existing.code}`
          : "Prosimo pocakajte pred ponovno povezavo.";
        await this.kick(mcUsername, reason);
        return;
      }

      logger.info(`JoinGuard: issuing challenge for ${mcUsername}`);
      await this.issueChallenge(mcUsername, link.discord_id);
    } catch (err) {
      logger.error(`JoinGuard: Error during login verification for ${mcUsername}:`, err);
      await this.kick(mcUsername, "Napaka pri preverjanju varnosti. Prosimo, poskusite znova.");
    }
  }

  public async handlePlayerQuit(mcUsername: string): Promise<void> {
    if (await this.configService.isOnlineMode()) return;

    await this.linkService.recordDisconnect(mcUsername);
    logger.debug(`JoinGuard: recorded disconnect for ${mcUsername}`);
  }

  public async handleCollision(mcUsername: string): Promise<void> {
    if (await this.configService.isOnlineMode()) return;

    await this.linkService.grantEmergencyGrace(mcUsername);
    logger.warn(`JoinGuard: collision detected for ${mcUsername}`);

    const link = await this.linkService.getLinkByMC(mcUsername);
    if (!link) return;

    if (this.collisionNotifier) {
      try {
        await this.collisionNotifier.sendCollisionAlert(link.discord_id, mcUsername);
        logger.info(`JoinGuard: collision alert dispatched for ${mcUsername}`);
      } catch (err) {
        logger.error(`JoinGuard: failed to send collision alert for ${mcUsername}:`, err);
      }
    }
  }

  public async verifyCode(discordId: string | number, code: string): Promise<{ success: boolean; message: string }> {
    const cleanCode = code.toUpperCase().trim();
    const id = String(discordId);
    const now = Date.now() / 1000;

    let matchedUsername: string | null = null;
    let expired = false;

    for (const [mcUsername, challenge] of this.activeChallenges.entries()) {
      if (challenge.discord_id === id) {
        if (challenge.code === cleanCode) {
          if (now > challenge.expires_at) {
            expired = true;
            this.clearChallenge(mcUsername);
          } else {
            matchedUsername = mcUsername;
          }
          break;
        }
      }
    }

    if (expired) {
      return {
        success: false,
        message: "Koda je potekla. Prilogiras se na streznik znova in dobit bos novo kodo."
      };
    }

    if (matchedUsername) {
      this.clearChallenge(matchedUsername);
      await this.linkService.recordVerified(matchedUsername);
      logger.info(`JoinGuard: challenge completed for ${matchedUsername}: grace window opened`);
      return {
        success: true,
        message: `Identiteta potrjena! Imas **30 minut** da se prilogiras kot **${matchedUsername}**.`
      };
    }

    // Check if user even had any active challenge
    const hasAnyChallenge = Array.from(this.activeChallenges.values()).some((c) => c.discord_id === id);
    if (!hasAnyChallenge) {
      return {
        success: false,
        message:
          "Ni aktivnega izziva za tvoj racun. Prilogiras se na streznik najprej, nato vtipkaj kodo ki jo dobis na kick screenu."
      };
    }

    return {
      success: false,
      message: "Napacna koda. Preveri kick reason in poskusi znova."
    };
  }

  public getActiveChallenge(mcUsername: string): ActiveChallenge | undefined {
    return this.activeChallenges.get(mcUsername.toLowerCase());
  }

  private async issueChallenge(mcUsername: string, discordId: string): Promise<void> {
    const key = mcUsername.toLowerCase();
    const code = this.generateCode();
    const now = Date.now() / 1000;
    const expiresAt = now + CHALLENGE_TIMEOUT;

    this.clearChallenge(key);

    this.activeChallenges.set(key, {
      discord_id: discordId,
      code,
      expires_at: expiresAt
    });

    this.kickCooldowns.set(key, now);

    const timer = setTimeout(() => {
      this.clearChallenge(key);
      logger.debug(`JoinGuard: challenge expired for ${key}`);
    }, (CHALLENGE_TIMEOUT + 5) * 1000);

    this.expiryTimers.set(key, timer);

    const reason = `Verifikacija potrebna! Koda: ${code} V Discordu vtipkaj v #commands: /verify ${code} Imas 5 minut.`;
    await this.kick(mcUsername, reason);
  }

  private clearChallenge(key: string): void {
    const timer = this.expiryTimers.get(key);
    if (timer) {
      clearTimeout(timer);
      this.expiryTimers.delete(key);
    }
    this.activeChallenges.delete(key);
  }

  private async kick(mcUsername: string, reason: string): Promise<void> {
    await new Promise((r) => setTimeout(r, 500)); // Wait 500ms for player connection to stabilize
    const singleLine = reason.replace(/"/g, '\\"').replace(/\n/g, " | ");
    try {
      const res = await this.rconService.sendCommand(`kick ${mcUsername} "${singleLine}"`);
      if (res.success) {
        logger.info(`JoinGuard: kicked ${mcUsername}`);
      } else {
        logger.error(`JoinGuard: failed to kick ${mcUsername}: ${res.error}`);
      }
    } catch (err) {
      logger.error(`JoinGuard: exception while kicking ${mcUsername}:`, err);
    }
  }

  public dispose(): void {
    for (const timer of this.expiryTimers.values()) {
      clearTimeout(timer);
    }
    this.expiryTimers.clear();
    this.activeChallenges.clear();
    this.kickCooldowns.clear();
  }
}
