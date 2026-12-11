import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { IRconService } from "./rcon.service";

export type ModerationAction = "kick" | "whitelist-add" | "whitelist-remove" | "ban" | "pardon" | "op" | "deop";
export interface ModerationRequest { action: ModerationAction; player: string }
export interface ModerationRecord extends ModerationRequest {
  id: string; actor: string; timestamp: string;
  status: "pending" | "responded" | "unknown";
  response?: string;
}
export interface ModerationPolicy {
  canModerate(actor: string): boolean | Promise<boolean>;
  isOwner(actor: string): boolean | Promise<boolean>;
}
export interface ModerationResult { id: string; transportSuccess: boolean; response: string }

const commands: Readonly<Record<ModerationAction, string>> = Object.freeze({
  kick: "kick", "whitelist-add": "whitelist add", "whitelist-remove": "whitelist remove",
  ban: "ban", pardon: "pardon", op: "op", deop: "deop"
});

/** Actor identifiers must come from an authenticated transport, never request JSON. */
export class ModerationService {
  constructor(private readonly rcon: Pick<IRconService, "sendCommand">, private readonly historyPath: string,
    private readonly policy: ModerationPolicy) {}

  private async append(record: ModerationRecord): Promise<void> {
    await mkdir(dirname(this.historyPath), { recursive: true });
    await appendFile(this.historyPath, JSON.stringify(record) + "\n", { encoding: "utf8", mode: 0o600 });
  }

  async execute(request: ModerationRequest, actor: string): Promise<ModerationResult> {
    if (!request || typeof request !== "object") throw new Error("Invalid moderation action");
    // Snapshot fields before validation and asynchronous policy checks.
    const { action, player } = request;
    if (!Object.prototype.hasOwnProperty.call(commands, action)) throw new Error("Invalid moderation action");
    if (typeof player !== "string" || !/^[A-Za-z0-9_]{1,16}$/.test(player)) throw new Error("Invalid Minecraft player name");
    if (typeof actor !== "string" || !actor.trim() || actor.length > 256) throw new Error("Invalid actor");
    if (!await this.policy.canModerate(actor)) throw new Error("Forbidden");
    if ((action === "op" || action === "deop") && !await this.policy.isOwner(actor)) throw new Error("Owner required");
    const record: ModerationRecord = { id: randomUUID(), timestamp: new Date().toISOString(), actor, action, player, status: "pending" };
    await this.append(record); // Fail closed before any mutation if audit storage is unavailable.
    let result: { success: boolean; response: string };
    try {
      result = await this.rcon.sendCommand(`${commands[action]} ${player}`, { retry: false });
    } catch {
      result = { success: false, response: "RCON transport failed; outcome unknown" };
    }
    const completed: ModerationRecord = { ...record, status: result.success ? "responded" : "unknown", response: result.response };
    try { await this.append(completed); } catch { throw new Error(`Audit completion failed for ${record.id}; mutation outcome may be unknown; do not retry`); }
    return { id: record.id, transportSuccess: result.success, response: result.response };
  }

  async history(): Promise<ModerationRecord[]> {
    let data: string;
    try { data = await readFile(this.historyPath, "utf8"); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
    const records = new Map<string, ModerationRecord>();
    for (const line of data.split("\n")) {
      if (!line) continue;
      const record = JSON.parse(line) as ModerationRecord;
      records.set(record.id, record);
    }
    return [...records.values()];
  }
}
