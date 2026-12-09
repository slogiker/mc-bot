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
  name?: string;
  disabled_reason?: unknown;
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
      const res = await fetch(`${this.apiUrl}/v1/agents/rundata`, {
        method: "POST",
        headers: {
          Authorization: `Agent-Key ${secretKey.trim()}`,
          "Content-Type": "application/json",
          "User-Agent": "mc-bot/4.0.0",
        },
        body: "{}",
        signal: AbortSignal.timeout(8000)
      });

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

      const payload = await res.json() as { data?: { tunnels?: PlayitTunnel[] } };
      const tunnels = (payload.data?.tunnels ?? []).filter((tunnel) => !tunnel.disabled_reason);
      const target = tunnels.find((tunnel) => tunnel.tunnel_type === "minecraft-java")
        ?? tunnels.find((tunnel) => tunnel.port_type === "tcp" || tunnel.port_type === "both");
      const address = target?.display_address?.trim() || (
        target?.assigned_ip && target.assigned_port ? `${target.assigned_ip}:${target.assigned_port}` : null
      );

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
      const { stdout } = await execFileAsync("playit-cli", ["claim", "generate"], { timeout: 10_000 });
      return stdout.trim();
    } catch (err: any) {
      logger.error("PlayitService: Failed to generate claim code:", err);
      throw new Error(`Failed to execute 'playit-cli claim generate': ${err.message}`);
    }
  }

  async getTunnelAddress(): Promise<{ ip: string; port: number } | null> {
    const status = await this.fetchAddress();
    if (!status.address) return null;
    const parts = status.address.match(/^(\[[^\]]+\]|[^:]+)(?::(\d{1,5}))?$/);
    if (!parts?.[1]) return null;
    const port = Number(parts[2] ?? "25565");
    if (port < 1 || port > 65535) return null;
    return { ip: parts[1], port };
  }
}
