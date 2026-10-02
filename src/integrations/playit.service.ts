import { execFile } from "child_process";
import util from "util";
import { logger } from "../core/logger";

const execFileAsync = util.promisify(execFile);

export interface PlayitTunnel {
  id: string;
  tunnel_type: string;
  port_type: string;
  port_count: number;
  assigned_ip: string | null;
  assigned_port: number | null;
  display_address?: string;
}

export interface PlayitStatus {
  address: string | null;
  error?: string;
  isCached: boolean;
}

export class PlayitService {
  private cachedAddress: string | null = null;
  private cacheTimestamp = 0;
  private readonly cacheTtlMs = 7200 * 1000; // 2 hours (matching Python CACHE_TTL = 7200)

  constructor(
    private readonly apiUrl: string = "https://api.playit.gg",
    private readonly secretKeyProvider: () => Promise<string | null>
  ) {}

  async fetchAddress(forceFresh = false): Promise<PlayitStatus> {
    const now = Date.now();
    if (!forceFresh && this.cachedAddress && now - this.cacheTimestamp < this.cacheTtlMs) {
      return {
        address: this.cachedAddress,
        isCached: true,
      };
    }

    const secretKey = await this.secretKeyProvider();
    if (!secretKey || !secretKey.trim()) {
      return {
        address: null,
        error: "Playit secret key is missing. Set PLAYIT_SECRET_KEY in .env or run installer.",
        isCached: false,
      };
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);

      const res = await fetch(`${this.apiUrl}/account/tunnels`, {
        headers: {
          Authorization: `Agent-Key ${secretKey.trim()}`,
          "User-Agent": "mc-bot/4.0.0",
        },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.status === 401) {
        return {
          address: null,
          error: "Playit authentication failed (401 Unauthorized). Check your secret key.",
          isCached: false,
        };
      }

      if (!res.ok) {
        return {
          address: null,
          error: `Playit API returned status ${res.status}. Tunnel may not be claimed.`,
          isCached: false,
        };
      }

      const data = (await res.json()) as any;
      const tunnels: any[] = Array.isArray(data) ? data : data.tunnels || [];

      if (tunnels.length === 0) {
        return {
          address: null,
          error: "No Playit tunnels configured for this agent.",
          isCached: false,
        };
      }

      // Find minecraft tunnel
      const mcTunnel = tunnels.find(
        (t) =>
          t.tunnel_type === "minecraft-java" ||
          t.name?.toLowerCase().includes("minecraft") ||
          t.port_type === "both" ||
          t.port_type === "tcp"
      );

      const target = mcTunnel || tunnels[0];
      const address = target?.display_address || target?.assigned_ip
        ? `${target.assigned_ip}:${target.assigned_port}`
        : null;

      if (!address) {
        return {
          address: null,
          error: "Playit tunnel is still initializing. Please try again shortly.",
          isCached: false,
        };
      }

      this.cachedAddress = address;
      this.cacheTimestamp = now;
      logger.info(`PlayitService: Resolved address: ${address}`);

      return {
        address,
        isCached: false,
      };
    } catch (err: any) {
      logger.warn(`PlayitService: Network error fetching Playit address: ${err.message}`);
      return {
        address: this.cachedAddress, // fallback to stale cache if available
        error: `Network error connecting to Playit API: ${err.message}`,
        isCached: Boolean(this.cachedAddress),
      };
    }
  }

  async generateClaimCode(): Promise<string> {
    try {
      const { stdout } = await execFileAsync("playit", ["claim", "generate"]);
      return stdout.trim();
    } catch (err: any) {
      logger.error("PlayitService: Failed to generate claim code:", err);
      throw new Error(`Failed to execute 'playit claim generate': ${err.message}`);
    }
  }

  async getTunnelAddress(): Promise<{ ip: string; port: number } | null> {
    const status = await this.fetchAddress();
    if (!status.address) return null;
    const parts = status.address.split(":");
    return {
      ip: parts[0] || status.address,
      port: parts[1] ? parseInt(parts[1], 10) : 25565
    };
  }
}
