import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { BotConfigSchema, UserConfigSchema } from "../config/schemas";

export const linkRecordsSchema = z.record(z.object({
  mc_username: z.string().regex(/^[A-Za-z0-9_]{1,16}$/),
  is_premium: z.boolean(),
  linked_at: z.string(),
  last_verified: z.number().nullable().default(null),
  last_disconnect: z.number().nullable().default(null)
}));

type DocumentName = "user_config" | "bot_config" | "mc_links";
type ParseLegacy = (
  raw: string,
  reviver: (key: string, value: unknown, context?: { source?: string }) => unknown
) => unknown;

function readLegacy(filename: string): unknown {
  try {
    const raw = readFileSync(filename, "utf8");
    return (JSON.parse as ParseLegacy)(raw, (key, value, context) =>
      key.endsWith("_id") && typeof value === "number" && /^\d+$/.test(context?.source ?? "")
        ? context!.source
        : value
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new Error(`Could not import legacy data from ${filename}`, { cause: error });
  }
}

export class BotDatabase {
  private readonly db: DatabaseSync;

  constructor(projectRoot: string, memoryOnly = false) {
    const data = path.join(projectRoot, "data");
    if (!memoryOnly) mkdirSync(data, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(memoryOnly ? ":memory:" : path.join(data, "mc-bot.sqlite"));
    try {
      this.db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;");
      this.transaction(() => {
        const version = Number(this.db.prepare("PRAGMA user_version").get()?.user_version);
        if (version === 1) return;
        if (version !== 0) throw new Error("This database requires a newer MC-Bot version.");
        this.db.exec("CREATE TABLE documents (name TEXT PRIMARY KEY, content TEXT NOT NULL CHECK(json_valid(content))) STRICT;");

        const userFile = readLegacy(path.join(data, "user_config.json"));
        const botFile = readLegacy(path.join(data, "bot_config.json"));
        const oldFile = userFile === undefined || botFile === undefined
          ? readLegacy(path.join(projectRoot, "config.json"))
          : undefined;
        const old = z.record(z.unknown()).parse(oldFile ?? {});
        const user = userFile ?? {
          java_ram_min: old.java_xms,
          java_ram_max: old.java_xmx,
          backup_time: old.backup_time,
          backup_keep_days: old.backup_retention_days,
          restart_time: old.restart_time,
          timezone: old.timezone,
          permissions: old.permissions
        };
        const bot = botFile ?? old;
        this.set("user_config", UserConfigSchema.parse(user));
        this.set("bot_config", BotConfigSchema.parse(bot));
        this.set("mc_links", linkRecordsSchema.parse(readLegacy(path.join(data, "mc_links.json")) ?? {}));
        this.db.exec("PRAGMA user_version = 1;");
      });
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  get<T>(name: DocumentName, schema: z.ZodType<T, z.ZodTypeDef, unknown>): T {
    const row = this.db.prepare("SELECT content FROM documents WHERE name = ?").get(name);
    if (typeof row?.content !== "string") throw new Error(`Missing database document: ${name}`);
    return schema.parse(JSON.parse(row.content));
  }

  update<T>(
    name: DocumentName,
    schema: z.ZodType<T, z.ZodTypeDef, unknown>,
    apply: (draft: T) => T | void
  ): T {
    return this.transaction(() => {
      const current = this.get(name, schema);
      const updated = schema.parse(apply(current) ?? current);
      this.set(name, updated);
      return updated;
    });
  }

  close(): void {
    this.db.close();
  }

  private set(name: DocumentName, data: unknown): void {
    this.db.prepare(`INSERT INTO documents (name, content) VALUES (?, ?)
      ON CONFLICT(name) DO UPDATE SET content = excluded.content`).run(name, JSON.stringify(data));
  }

  private transaction<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}
