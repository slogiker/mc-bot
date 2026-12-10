import { Rcon } from "rcon-client";
import { logger } from "../core/logger";

export interface RconResult {
  success: boolean;
  response: string;
}

interface RconOptions { retry?: boolean }

export interface IRconService {
  execute(command: string): Promise<RconResult>;
  sendCommand(command: string, options?: RconOptions): Promise<{ success: boolean; response: string; error?: string }>;
  isConnected(): Promise<boolean>;
  disconnect(): Promise<void>;
}

export class RconService implements IRconService {
  private client: Rcon | null = null;
  private connecting = false;

  constructor(
    private readonly host: string = "127.0.0.1",
    private readonly port: number = 25575,
    private readonly password: () => string
  ) {}

  private async getClient(): Promise<Rcon> {
    if (this.client && this.client.authenticated) {
      return this.client;
    }

    if (this.connecting) {
      // Wait for in-flight connection
      await new Promise((resolve) => setTimeout(resolve, 200));
      return this.getClient();
    }

    this.connecting = true;
    try {
      const pass = this.password();
      if (!pass) {
        throw new Error("RCON password is not configured");
      }

      this.client = new Rcon({
        host: this.host,
        port: this.port,
        password: pass,
        timeout: 5000,
      });

      await this.client.connect();
      logger.info("RCON: Connected and authenticated successfully.");
      return this.client;
    } finally {
      this.connecting = false;
    }
  }

  async execute(command: string, { retry = true }: RconOptions = {}): Promise<RconResult> {
    try {
      const client = await this.getClient();
      const response = await client.send(command);
      return { success: true, response };
    } catch (err: any) {
      logger.warn(`RCON command failed: ${err.message}. ${retry ? "Attempting reconnect..." : "Not retrying."}`);
      await this.disconnect();
      if (!retry) return { success: false, response: `RCON Error: ${err.message}` };

      // Retry once with a fresh connection
      try {
        const client = await this.getClient();
        const response = await client.send(command);
        return { success: true, response };
      } catch (retryErr: any) {
        logger.error(`RCON reconnect failed for '${command}': ${retryErr.message}`);
        return { success: false, response: `RCON Error: ${retryErr.message}` };
      }
    }
  }

  async sendCommand(command: string, options?: RconOptions): Promise<{ success: boolean; response: string; error?: string }> {
    const res = await this.execute(command, options);
    return {
      success: res.success,
      response: res.response,
      error: res.success ? undefined : res.response
    };
  }

  async isConnected(): Promise<boolean> {
    try {
      const res = await this.execute("list");
      return res.success;
    } catch {
      return false;
    }
  }

  async disconnect(): Promise<void> {
    if (this.client) {
      try {
        await this.client.end();
      } catch {
        // ignore disconnect errors
      }
      this.client = null;
      logger.info("RCON: Connection closed.");
    }
  }
}
