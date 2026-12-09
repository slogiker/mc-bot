import { logger } from "../core/logger";

export interface MojangProfile {
  id: string;
  name: string;
}

export class MojangService {
  constructor(private readonly baseUrl: string = "https://api.mojang.com") {}

  async verifyPremiumAccount(username: string, timeoutMs = 3000): Promise<boolean> {
    const url = `${this.baseUrl}/users/profiles/minecraft/${encodeURIComponent(username)}`;

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      const response = await fetch(url, {
        signal: controller.signal,
        headers: { "User-Agent": "mc-bot/4.0.0" },
      });
      clearTimeout(timer);

      if (response.status === 200) {
        const data = (await response.json()) as MojangProfile;
        return typeof data === "object" && data !== null && Boolean(data.id);
      }

      if (response.status === 204 || response.status === 404) {
        // Confirmed non-premium account
        return false;
      }

      logger.warn(
        `MojangService: Unexpected status ${response.status} for '${username}'. Failing closed.`
      );
      return false;
    } catch (err: any) {
      logger.warn(`MojangService: Failed to reach Mojang API for '${username}': ${err.message}. Failing closed.`);
      return false;
    }
  }
}

export const mojangService = new MojangService();
