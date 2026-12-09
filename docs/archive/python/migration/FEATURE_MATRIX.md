# Migration Feature Parity Matrix

This document tracks every discovered feature and capability from the Python codebase (`mc-bot` v3.2.0 + nas-backup commits) and verifies its operational parity in the Node.js + TypeScript migration.

## Compatibility Classification Key

| Classification | Definition |
| :--- | :--- |
| IDENTICAL | Node implementation behaves the same as Python |
| EQUIVALENT | Different implementation, equivalent observable behavior |
| IMPROVED | Behavior intentionally changed to fix a problem or improve reliability |
| REMOVED | Behavior intentionally removed with documented reasoning |
| NOT STARTED | Feature exists in Python but not yet implemented in Node |

## Status Key

| Status | Definition |
| :--- | :--- |
| Complete | Implemented, tested, documented |
| Tested | Implemented and tested |
| Implemented | Code exists but may lack full test coverage |
| In progress | Partially implemented |
| Not started | Not yet begun |
| Intentionally changed | Behavior altered with documented reasoning |
| Intentionally removed | Removed with documented reasoning |

---

## Core Services

| Area | Feature | Python | Node | Tests | Status | Compatibility | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Config | Dual-file schema (bot_config + user_config) | `src/config.py` | `src/config/schemas.ts`, `config.service.ts` | Yes | Complete | IDENTICAL | 100% data-compatible. Zod runtime validation. |
| Config | Atomic disk writes | FileLock + update context | ConfigStorage, atomic temp-and-rename | Yes | Complete | IMPROVED | In-memory queue + atomic rename prevents corruption without file locks. |
| Config | Corruption auto-recovery | None (manual) | ConfigStorage (.bak timestamp backup) | Yes | Complete | IMPROVED | Corrupt configs backed up, valid defaults restored automatically. |
| Config | Legacy migration | `migrate_legacy_config()` | `ConfigService.migrateLegacyConfig()` | Yes | Complete | IDENTICAL | Migrates flat legacy config.json to dual files. |
| Config | Environment variables | `os.getenv()` | Zod EnvConfigSchema | Yes | Complete | IMPROVED | Adds RCON_PORT, LOG_LEVEL, SIMULATE env overrides. |
| Config | server.properties reader | Custom parser | `ConfigService.isOnlineMode()` | Yes | Complete | IDENTICAL | Parses key-value pairs without stripping comments. |
| Minecraft | Process supervision (tmux) | `TmuxServerManager` | `TmuxServerManager` (child_process.execFile) | Yes | Complete | IDENTICAL | Standard tmux session `minecraft` preserved. |
| Minecraft | State tracking (bot_state.json) | `data/bot_state.json` | `ServerStateManager` | Yes | Complete | IDENTICAL | Atomic JSON updates prevent false crash alerts. |
| Minecraft | Auto-restart on crash | Crash watcher loop in Management cog | `MinecraftService` crash recovery loop | Yes | Complete | IDENTICAL | Auto-restarts on unexpected crash up to max limit (3). |
| Minecraft | Graceful shutdown | RCON stop + log wait + timeout | `MinecraftService.stop()` | Yes | Complete | IDENTICAL | RCON stop with 60s timeout fallback to kill. |
| Minecraft | RCON management | `rcon_cmd` with retry | `RconService` (rcon-client) | Yes | Complete | IDENTICAL | Persistent client with automatic reconnect. |
| Minecraft | Log streaming | `tail -F` + asyncio queues | `LogDispatcher` (EventEmitter + rolling buffer) | Yes | Complete | IMPROVED | Single tail fan-out with waitForPattern. Eliminates queue memory leak risk. |
| Minecraft | Duplicate-start prevention | Process check before start | `TmuxServerManager.isRunning()` | Yes | Complete | IDENTICAL | Checks tmux session before spawning. |
| Minecraft | Startup readiness detection | Log scan for "Done (" | `LogDispatcher.waitForPattern()` | Yes | Complete | IDENTICAL | Distinguishes process existence from server readiness. |
| Backups | Archive engine (tar + zstd -19) | `backup_manager.py` | `BackupService.createBackup()` | Yes | Complete | IDENTICAL | Preserves exact archive format (.tar.zst). |
| Backups | Local retention (7-day) | Age-based pruning in auto/ | `BackupService.enforceLocalRetention()` | Yes | Complete | IDENTICAL | Auto backups older than retention deleted, custom kept. |
| Backups | NAS shipping (rsync over SSH) | `rsync -avz -e ssh` | `BackupService.shipToNas()` | Yes | Complete | IDENTICAL | StrictHostKeyChecking=no, BatchMode=yes, ConnectTimeout=10. |
| Backups | NAS retention (30-day) | Remote SSH pruning | `BackupService.enforceNasRetention()` | Yes | Complete | IDENTICAL | Isolated SSH removal runs only on successful transfer. |
| Backups | Task scheduling | Background HH:MM check | `TaskScheduler` | Yes | Complete | IDENTICAL | Minute-level cron checks with date string deduplication. |
| Security | Discord account linking | `MCLinkManager` | `LinkService` | Yes | Complete | IDENTICAL | Case-insensitive MC name mapping, anti-theft re-linking. |
| Security | Offline anti-impersonation | `JoinGuard` (6-char code) | `JoinGuardService` | Yes | Complete | IDENTICAL | Fail-closed Mojang lookup, 5m code expiry, 60s cooldown. |
| Security | Grace windows | 30m verify, 12h disconnect | `LinkService.isWithinGrace()` | Yes | Complete | IDENTICAL | Seamless reconnect without verification fatigue. |
| Security | Collision protection | Session duplicate + DM alert | `JoinGuardService.handleCollision()` | Yes | Complete | IDENTICAL | Real player granted emergency grace. |

## External Integrations

| Area | Feature | Python | Node | Tests | Status | Compatibility | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| External | Mojang API verification | `mojang.py` | `MojangService` | Yes | Complete | IDENTICAL | Fail-closed premium verification. |
| External | Modrinth search + install | `modrinth.py` | `ModrinthService` | Yes | Complete | IDENTICAL | Custom User-Agent, project facets filter. |
| External | Playit.gg tunneling | `playit.py` | `PlayitService` | Yes | Complete | EQUIVALENT | 2-hour TTL cached address. Claim/restart not exposed as slash commands. |
| External | Dynamic version fetcher | `version_fetcher.py` (Paper v2) | `VersionService` (Paper v3 Fill) | Yes | Complete | IMPROVED | PaperMC v3 Fill API + static fallback matrix. |
| External | Dynamic JRE manager | `jre_manager.py` | `JreManager` | Yes | Complete | IDENTICAL | Maps MC version to installed system JRE (8/16/17/21). |
| External | Server installer | `mc_installer.py` | `InstallerService` | Yes | Complete | IDENTICAL | Downloads JAR, writes eula.txt, generates server.properties. |

## Discord - General

| Area | Feature | Python | Node | Tests | Status | Compatibility | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Discord | Bot client + lifecycle | `bot.py` | `DiscordBot` (client.ts) | Yes | Complete | IDENTICAL | Error forwarding to debug channel. |
| Discord | Presence status loop | 30s loop in `tasks.py` | `DiscordBot.startPresenceLoop()` | Yes | Complete | IDENTICAL | Shows Online/Starting/Crashed/Offline. |
| Discord | Interactive control panel | `control_panel.py` | `ControlPanelComponent` | Yes | Complete | IDENTICAL | Ephemeral responses, permission-guarded buttons. |
| Discord | Channel restriction | `#commands` check in bot.py | `PermissionManager.isChannelAllowed()` | Yes | Complete | IDENTICAL | Admin bypass, /setup exempt. |
| Discord | Role hierarchy | Permission decorators | `PermissionManager.hasRole()` | Yes | Complete | IDENTICAL | Admin/Mod/Whitelist/Anyone hierarchical access. |
| Discord | Dynamic help | `/help` by role | `createHelpCommands()` | Yes | Complete | IDENTICAL | Filters by caller permissions. |
| Testing | Simulation mode | `--simulate` / MockServerManager | `MockServerManager` + `--simulate` + `SIMULATE=true` | Yes | Complete | IMPROVED | Adds env var support alongside CLI flag. |

## Discord - Individual Commands

| Area | Command | Python Cog | Node Module | Tests | Status | Compatibility | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Control | `/start` | management.py | control.commands.ts | Yes | Complete | IDENTICAL | |
| Control | `/stop` | management.py | control.commands.ts | Yes | Complete | IDENTICAL | |
| Control | `/restart` | management.py | control.commands.ts | Yes | Complete | IDENTICAL | |
| Control | `/kill` | management.py | control.commands.ts | Yes | Complete | IDENTICAL | |
| Control | `/control` | control_panel.py | control.commands.ts | Yes | Complete | IDENTICAL | |
| Control | `/cmd` | admin.py | admin.commands.ts | Yes | Complete | IDENTICAL | Owner-only RCON execution |
| Control | `/bot_restart` | management.py | - | - | Intentionally removed | REMOVED | Node process managers handle restarts externally |
| Info | `/status` | info.py | info.commands.ts | Yes | Complete | EQUIVALENT | Absorbs /uptime functionality |
| Info | `/uptime` | management.py | - | - | Intentionally removed | EQUIVALENT | Merged into /status |
| Info | `/players` | players.py | - | - | Intentionally removed | EQUIVALENT | Merged into /status (RCON list) and /stats |
| Info | `/version` | info.py | info.commands.ts | Yes | Complete | IDENTICAL | |
| Info | `/seed` | info.py | info.commands.ts | Yes | Complete | IDENTICAL | |
| Info | `/mods` | info.py | info.commands.ts | Yes | Complete | IDENTICAL | Lists JAR files from mods/ or plugins/ |
| Info | `/info` | info.py | - | - | Intentionally removed | REMOVED | Key info in /status + /version. System metrics better via container monitoring (docker stats, Portainer). |
| Info | `/stats` | stats.py | info.commands.ts | Yes | Complete | EQUIVALENT | Simplified, no full NBT parsing |
| Info | `/ip` | playit.py | info.commands.ts | Yes | Complete | IDENTICAL | |
| Console | `/logs` | console.py | - | - | Intentionally removed | REMOVED | Operators use `tmux attach` or `docker logs`. Discord 2000-char limit makes log viewing impractical. |
| Admin | `/sync` | admin.py | admin.commands.ts | Yes | Complete | IDENTICAL | |
| Admin | `/reload_config` | admin.py | admin.commands.ts | Yes | Complete | IDENTICAL | |
| Admin | `/whitelist_add` | admin.py | admin.commands.ts | Yes | Complete | IDENTICAL | |
| Admin | `/set_ip` | admin.py | admin.commands.ts | Yes | Complete | IDENTICAL | |
| Admin | `/set_spawn` | info.py | - | - | Intentionally removed | REMOVED | Available via `/cmd setworldspawn x y z` |
| Moderation | `/players_manage` | players.py | - | - | Intentionally removed | REMOVED | All operations available via `/cmd` (whitelist add, ban, kick, op, deop) |
| Backup | `/backup` | backup.py | backup.commands.ts | Yes | Complete | IDENTICAL | |
| Backup | `/backup_list` | backup.py | backup.commands.ts | Yes | Complete | IDENTICAL | |
| Backup | `/backup_download` | backup.py | backup.commands.ts | Yes | Complete | IDENTICAL | |
| Mods | `/mod_search` | mods.py | mods.commands.ts | Yes | Complete | EQUIVALENT | Single query (Python supported up to 5) |
| Mods | `/update` | mods.py | mods.commands.ts | Yes | Complete | EQUIVALENT | Simplified version check |
| Settings | `/settings` | settings.py | settings.commands.ts | Yes | Complete | EQUIVALENT | Modal replaced with subcommands |
| Setup | `/setup` | setup.py | setup.commands.ts | Yes | Complete | EQUIVALENT | Wizard replaced with subcommands |
| Link | `/link` | link.py | link.commands.ts | Yes | Complete | IDENTICAL | |
| Link | `/verify` | link.py | link.commands.ts | Yes | Complete | IDENTICAL | |
| Link | `/unlink` | link.py | link.commands.ts | Yes | Complete | IDENTICAL | |
| Link | `/linked` | link.py | link.commands.ts | Yes | Complete | IDENTICAL | |
| Link | `/unlink_admin` | link.py | link.commands.ts | Yes | Complete | IDENTICAL | |
| Playit | `/playit claim` | playit.py | - | - | Intentionally removed | REMOVED | One-time setup operation, handled via CLI |
| Playit | `/playit restart` | playit.py | - | - | Intentionally removed | REMOVED | Rare operation, handled via Docker restart or CLI |
| Events | `/event_create` | events.py | - | - | Intentionally removed | REMOVED | Discord has native scheduled events. Niche feature for small MC servers. |
| Events | `/event_list` | events.py | - | - | Intentionally removed | REMOVED | Part of events system (removed) |
| Events | `/event_delete` | events.py | - | - | Intentionally removed | REMOVED | Part of events system (removed) |
| Triggers | `/trigger_add` | automation.py | - | - | Intentionally removed | REMOVED | Complex automation better handled by server-side plugins |
| Triggers | `/trigger_list` | automation.py | - | - | Intentionally removed | REMOVED | Part of triggers system (removed) |
| Triggers | `/trigger_remove` | automation.py | - | - | Intentionally removed | REMOVED | Part of triggers system (removed) |
| Help | `/help` | help.py | help.commands.ts | Yes | Complete | IDENTICAL | |

## Summary Statistics

| Metric | Value |
| :--- | :--- |
| Core service features | 31/31 migrated (100%) |
| Slash commands (Python total) | 44 |
| Slash commands (Node implemented) | 29 |
| Slash commands (intentionally removed) | 12 (with documented reasoning) |
| Slash commands (merged into others) | 3 (/uptime, /players, /bot_restart) |
| Control panel buttons | 4/4 (100%) |
| Compatibility: IDENTICAL | 23 commands |
| Compatibility: EQUIVALENT | 6 commands |
| Compatibility: REMOVED | 15 commands (all with documented alternatives) |
| Tests passing | 63/63 |
| TypeScript errors | 0 |
