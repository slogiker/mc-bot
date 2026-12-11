# v4 feature decisions and roadmap

Status: migration in progress. Baseline: legacy `main` (`6f935e1`) and its `nas-backup` variant
(`8e26d73`); Python is a read-only reference in Git history, not part of the v4 runtime or test tree.

**Release goal: behavior parity before new features.** Existing Discord workflows remain migration
requirements even when the dashboard also offers them. Share the underlying TypeScript services,
but retain the legacy entry points, inputs, permissions and persisted data unless an equivalent
is agreed. The older keep/drop table is not approval to remove working legacy behavior. Confirm each workflow
against legacy code and exercise the equivalent TypeScript entry point before calling it migrated.

## Agreed migration decisions (partially implemented)

1. **`/update` first.** Restore coordinated updates of Minecraft and installed add-ons. Preview
   exact changes and incompatible add-ons before confirmation; block the update if preflight
   fails. Keep a recoverable copy of the JAR, add-ons, configuration and world. On a disposable
   server, verify a successful boot and a failed boot followed by a complete rollback.
2. **Player moderation.** Keep quick actions such as kick and whitelist in Discord. Put detailed
   ban management, OP/deop and action history in the dashboard. Both surfaces share TypeScript
   services and authorization rules; verify that neither permits actions the other denies.
3. **Events.** Keep the Discord event workflows, using Discord Scheduled Events as the source of
   truth instead of a separate calendar. Verify what happens to existing events, reminders and
   role mentions before retiring the legacy behavior.

Current slice: read-only update previews in Discord and the dashboard; metadata-driven fresh installs for modern Forge and stable NeoForge; managed Java selection; structured moderation with audit history; native event commands. Live Discord verification, legacy reminder/mention migration, a current ban roster, mod installation and coordinated upgrade/rollback remain open.

No decision was made on changing chat triggers. The active runtime and tests remain Python-free.

## Migration gaps (current priorities)

| Legacy workflow | Current v4 status | Acceptance test |
| --- | --- | --- |
| `/logs` (`cogs/console.py`) | Five filters are back with `/logs [filter]` in the full Discord command set. Replies are private and admin-restricted; Python's per-command permissions and interactive filter/refresh buttons are not ported. | Check each filter with mixed logs and verify role and channel restrictions in a disposable guild. |
| `/mod_search` install and `/update` server plus mods (`cogs/mods.py`) | Discovery and a server JAR-only install are not parity. Python offered multi-mod selection and install; `/update` also updated mods. Do not copy the in-place mutation path. | Resolve compatible versions/dependencies on a disposable install; confirm successful boot and restore after a failed upgrade. |
| `/players_manage`, `/set_spawn`, `/uptime`, technical `/info` | Legacy operator workflows still need ports or approved equivalents; a raw console and the current shorter `/info` are not exact replacements. | Compare role-gated actions, output and persistence with the old bot. |
| `/event_*`, `/trigger_*`, Playit management, legacy config and backup UX | Audit actual command registration, scheduling and persisted data. Events and Playit management need functional equivalents; do not activate imported chat-to-console rules implicitly. | Migrate disposable legacy data, verify reminders, verify explicit permissions for actions, and demonstrate tunnel status and backups without exposing credentials. |

After these gaps, audit additional background cogs (player tracking, crash analysis, disk
maintenance) and verify scheduled tasks, recovery and migration against an existing disposable
world. Disabled `_economy.py` is not part of the enabled Python baseline.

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
| Software version upgrade | `/update` upgraded the server JAR and mods | `/update` reports releases; dashboard installs the server JAR only | **Partial.** Keep the staged JAR path and port coordinated add-on updates before calling this parity. |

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
| `/players_manage` GUI (ban/whitelist/op) | interactive panel | `/whitelist_add` + `/cmd` | **Port the workflow.** Quick actions in Discord; detailed moderation and history in the dashboard. |
| `/info` (CPU/RAM/disk embed) | yes | dashboard overview | **Drop as a command.** Host metrics belong to `docker stats`/Portainer and the dashboard, not to a 25-field Discord embed. |
| `/set_spawn` | yes | `/cmd setworldspawn` | **Drop as a command.** It wrote coordinates the bot never used; the world owns spawn. |
| Account linking, 6-char verify, grace windows, collision handling | yes | yes | **Keep** |
| Slovenian localization of link flow | yes | no | **Upgrade, low priority.** Only the four link messages; a full i18n layer is not worth it. |

### Operator tools

| Capability | Python | v4 now | Decision |
| --- | --- | --- | --- |
| `/cmd` raw console | owner only | `admin.commands.ts` + dashboard console | **Keep**, and the dashboard is now the comfortable path: history, output pane, confirmation for state-changing commands, no automatic resend. |
| `/logs` tail | Private, with five filters and refresh buttons | Private, bounded `/logs [filter]` | **Partial.** Filters ported; compare permissions and interaction controls before marking parity. |
| `/sync`, `/reload_config` | yes | yes | **Keep** |
| `/ip`, `/set_ip` | yes | yes | **Keep** |
| Playit claim / restart commands | `/playit claim`, `/playit restart` | — | **Drop from Discord.** Claim is a one-time browser flow; restart is a container restart. The dashboard shows tunnel state and the address. |
| Events with Discord reminders | `/event_create`, `/event_list`, `/event_delete` | — | **Port the commands** to Discord Scheduled Events; check legacy reminders and mentions separately. |
| Chat triggers (phrase → RCON) | `/trigger_add`, `/trigger_list`, `/trigger_remove` | — | **Undecided.** Review allowed actions and permissions before enabling any imported trigger. |
| Economy | `/balance`, `/pay` (disabled) | — | **Drop.** Disabled in Python already. Minecraft server economy is a plugin's job. |
| `/update` | Upgrades server and mods | Reports releases | **Partial** (see lifecycle). |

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
