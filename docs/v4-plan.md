# v4 feature decisions and roadmap

Status: draft, 2026-12-10. Scope: what the Python 3 bot (`main`, v3.2.0 + `nas-backup`) did, what the
Node/TypeScript v4 bot does now, and what happens to each capability.

The rule applied to every row: **one authoritative surface per capability.** The dashboard owns
anything that changes server state or exposes operator secrets; Discord owns anything a player does
from inside the game; nothing is implemented twice.

## 1. Decisions

Legend — **Keep** (v4 already matches, keep as is), **Upgrade** (v4 has it, but weaker than Python),
**Drop** (deliberately gone, with the replacement named), **New** (not in Python, added in v4).

### Server lifecycle

| Capability | Python | v4 now | Decision |
| --- | --- | --- | --- |
| start / stop / restart / kill | `/start` `/stop` `/restart` `/kill`, control panel | same, Discord + dashboard, overlap guard | **Keep** |
| Readiness detection | log scan for `Done (` | `LogDispatcher.waitForPattern` | **Keep** |
| Crash auto-restart | watcher loop, max 3 | `MinecraftService` recovery loop | **Keep** |
| `/bot_restart` | hot-restart of the Python process | — | **Drop.** Restarting the bot is a container concern (`docker compose restart`). Doing it from inside the process it kills is how you get a half-dead bot. |
| Scheduled daily restart | yes | yes | **Keep** |
| Software version upgrade | `/update` only *reported* the configured version | `/update` also only reports | **Upgrade.** Real check against the platform API, then a staged install: download to a temp file, verify it is a real JAR, keep the old jar, swap by rename, restore on any failure. `SoftwareService`, M2 below. |

### Backups

| Capability | Python | v4 now | Decision |
| --- | --- | --- | --- |
| tar + zstd archive | yes | yes | **Keep** |
| Manual and scheduled | `/backup`, `/backup_now` (5-min cooldown) | `/backup`, scheduler | **Keep.** Cooldown only matters if a Discord button can be spammed; the dashboard already serializes operations. |
| List | `/backup_list` | `/backup_list`, dashboard | **Keep** |
| Download | `/backup_download` | `/backup_download` (attachment) | **Keep.** Dashboard gets a download link; Discord keeps it for phones. |
| Retention (local 7d, NAS 30d) | yes | yes | **Keep** |
| Offsite copy (rsync over SSH) | yes, config hardcoded in source | `shipToNas`, configurable | **Keep**, improved: no host or key paths in a public repo. |
| **Verify a backup** | none | none | **New.** `RestoreService.verifyArchive`: zstd lists, tar lists, `level.dat` exists and is plausible, at least one region file, no `..` members. A backup nobody opened is not a backup. |
| **Restore** | none | none | **New.** Restore into the world directory with the old world moved aside to `world.pre-restore-*`, never deleted. Owner-only, server must be stopped. |
| Datapack-less world history | — | chunk grid | **Keep** |

### Players, stats, permissions

| Capability | Python | v4 now | Decision |
| --- | --- | --- | --- |
| Saved stats | `/stats`, playtime/deaths/joins | `/stats`, vanilla stats + live scoreboard, source and sample time labelled | **Upgrade complete.** Say "saved snapshot" everywhere; never imply live. |
| Live counters | datapack scoreboards | same | **Keep** |
| Inventory / NBT inspection | full NBT parse | read-only inventory, armor, offhand, ender chest, typed item tags | **Keep.** Editing live NBT needs a game-side integration and is out of v4 scope (see §3). |
| `/players` | own command | merged into `/status` and `/players` | **Keep** (one list, one source) |
| `/players_manage` GUI (ban/whitelist/op) | interactive panel | `/whitelist_add` + `/cmd` | **Drop the panel**, keep capability through `/cmd`. A moderation GUI is a dashboard feature if it ever returns; a Discord select menu cannot show the audit trail. |
| `/info` (CPU/RAM/disk embed) | yes | dashboard overview | **Drop as a command.** Host metrics belong to `docker stats`/Portainer and the dashboard, not to a 25-field Discord embed. |
| `/set_spawn` | yes | `/cmd setworldspawn` | **Drop as a command.** It wrote coordinates the bot never used; the world owns spawn. |
| Account linking, 6-char verify, grace windows, collision handling | yes | yes | **Keep** |
| Slovenian localization of link flow | yes | no | **Upgrade, low priority.** Only the four link messages; a full i18n layer is not worth it. |

### Operator tools

| Capability | Python | v4 now | Decision |
| --- | --- | --- | --- |
| `/cmd` raw console | owner only | `admin.commands.ts` + dashboard console | **Keep**, and the dashboard is now the comfortable path: history, output pane, confirmation for state-changing commands, no automatic resend. |
| `/logs` tail | `/logs [lines]` | — | **Upgrade later.** Bounded tail (last N lines, size-capped, one message) with a "download full log" button in the dashboard. A 2000-character Discord message is the wrong reader for a 40 MB log; the dashboard is the right one. Do not build a log *stream* into Discord. |
| `/sync`, `/reload_config` | yes | yes | **Keep** |
| `/ip`, `/set_ip` | yes | yes | **Keep** |
| Playit claim / restart commands | `/playit claim`, `/playit restart` | — | **Drop from Discord.** Claim is a one-time browser flow; restart is a container restart. The dashboard shows tunnel state and the address. |
| Events with Discord reminders | `/event_create`, `/event_list`, `/event_delete` | — | **Drop.** Discord native scheduled events already notify members, appear in the server's event list, and survive the bot being down. Reimplementing that is negative value. |
| Chat triggers (phrase → RCON) | `/trigger_add`, `/trigger_list`, `/trigger_remove` | — | **Drop, permanently.** A chat message that becomes an arbitrary console command is an unreviewable privilege path: any player who can type the phrase triggers it, and the phrase list is invisible to them. If automation is wanted, it belongs in a server-side plugin with its own permissions. |
| Economy | `/balance`, `/pay` (disabled) | — | **Drop.** Disabled in Python already. Minecraft server economy is a plugin's job. |
| `/update` version check | reports configured version | same | **Upgrade** (see lifecycle). |

### New in v4, not in Python

| Capability | Why it earns its place |
| --- | --- |
| Owner dashboard (loopback + operator key) | One screen for state, controls, console, backups, settings, world map, player data. The Python bot had no UI at all. |
| Versioned read API + scoped telemetry key | Lets a Grafana/Uptime Kuma panel read state without holding the operator key. |
| Discovered-chunk map | Answers "what has actually been generated", which `/mods`-era tooling never could. |
| Software planning view | Releases and Modrinth projects filtered by installed version and loader, with links. Read-only until the install path is staged and verified. |
| Ghost mode (`SIMULATE=true`) | Runs the full stack with no files touched and no JVM spawned. |
| SQLite storage with transactional import | Discord snowflake precision, retry-safe migration, originals preserved. |

## 2. Roadmap

Ordered by "what would hurt most if it stayed broken". Each phase has an exit test; a phase is not
done because the code exists.

### P0 — Safe software lifecycle (implemented)

Ship the staged install and the restore path before any one-click button appears anywhere.

- `SoftwareService.install` — version validation, download to `server.jar.download`, JAR magic and
  size check, old jar copied to a rollback directory, atomic rename swap, restore on any failure,
  no temp files left behind.
- `RestoreService` — verify archive, extract to staging, move old world aside, swap, roll back on
  failure, never delete the previous world.
- Wire both to the owner API and the dashboard Software/Backups tabs: check, then a confirm gate that
  names the target version and the rollback path. Server must be stopped; the API refuses otherwise.
- `/setup install` uses the same staged path, so there is no in-place jar write left in the codebase.
- Exit test: on a disposable server directory, install a deliberately corrupted jar (must roll back
  byte-identically), install a good jar (must swap and keep the old one), restore a truncated archive
  (must refuse with no world touched), restore a good archive (must produce a playable world).
- Status: implemented and unit-tested for every failure path above
  (`tests/unit/software-upgrade.test.ts`, `tests/unit/restore.test.ts`), plus a browser pass over the
  dashboard gates. Still unproven until one real upgrade and one real restore are performed on a
  disposable server with a real jar and a real world.

### P1 — Mod and plugin management

- Modrinth dependency resolution (project version dependencies, one level deep and reported, not
  silently pulled), compatibility filter against installed version and loader.
- Manifest at `mods/.mcbot-lock.json`: project, version id, file name, hash, install date, source.
- Install = download to temp, verify hash from the API response, move into `mods/`; uninstall =
  rename to `mods.disabled/` and record it, never delete. Restart required, stated in the UI.
- Refuse to touch a jar the manifest does not own, so hand-installed mods stay hand-managed.
- Exit test: install two mods plus a dependency, restart, verify the server reaches `Done (`, disable
  both, restart, verify the server still starts.

### P2 — Observability

- Logs: bounded tail API plus a dashboard log view with filter and download. No unbounded streaming.
- Tick health: `spark`/`tick query` when available, shown as TPS/MSPT with sample time, marked
  "unavailable" rather than guessed on Vanilla without the tool.
- Backup health: last successful backup, last verified archive, restore drill date.
- Retention for telemetry samples; distinguish stale from zero.

### P3 — Hardening and release

- Close the baseline audit: the production dependency audit reported three high-severity advisories
  (transitive `undici`, `ws`, and `zod`), triage reachability, then upgrade or document.
- Bind the dashboard to loopback by default with an explicit opt-in for any other binding; refuse to
  start with the operator key equal to a default or shorter than a floor.
- Audit log for mutations (who, what, target, result) written to SQLite.
- One documented upgrade path, tested: stop, back up, install, start, verify, roll back.
- Mark the `v4` draft ready only after the maintainer has run the acceptance checklist on a real
  world.

### P4 — Nice, not now

- Terrain tiles on the chunk map.
- Public HTTPS mode with owner sign-in (Discord OAuth) for remote access without SSH forwarding.
- Multiple server instances per bot.
- Companion integrations (Paper/Fabric telemetry plugins) in separate repositories.

## 3. Explicitly out of scope

- **Editing live player NBT or inventory.** Writing a connected player's save file while the server
  holds it in memory is how you corrupt a world. The honest path is an in-game command or a datapack,
  and neither gives the dashboard write access to NBT. v4 stays read-only here.
- **A web terminal.** Minecraft console commands are already available; a shell in the dashboard
  turns one stolen operator key into full host compromise. If shell access is needed, SSH exists.
- **Modpack (`.mrpack`/CurseForge) import.** Neither Python nor v4 resolves a pack's pinned mod set;
  "install this pack" needs a pack-format importer and a per-pack config merge. Say "not supported"
  rather than approximating it with individual mod installs.
