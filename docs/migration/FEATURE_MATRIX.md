# Migration Feature Parity Matrix

This document tracks every discovered feature and capability from the Python codebase (`mc-bot` v3.2.0 + nas-backup commits) and verifies its operational parity in the Node.js + TypeScript migration.

| Category | Feature | Python Component | TypeScript Service / Module | Tested | Status & Parity Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Config** | Dual-File Schema | `data/bot_config.json`, `data/user_config.json` | `src/config/schemas.ts`, `src/config/types.ts` | Yes | 100% data-compatible. Zod runtime validation. |
| **Config** | Atomic Disk Writes | `FileLock` + update context | `ConfigStorage`, atomic temp-and-rename | Yes | In-memory queue + atomic rename prevents file corruption. |
| **Config** | Corruption Auto-Recovery | None (manual) | `ConfigStorage` (.bak timestamp backup) | Yes | Corrupt configs backed up, valid defaults restored. |
| **Config** | Legacy Migration | `migrate_legacy_config()` | `ConfigService.migrateLegacyConfig()` | Yes | Migrates flat legacy `config.json` to dual files. |
| **Minecraft** | Process Supervision | `TmuxServerManager` (`tmux new-session`) | `TmuxServerManager` (`child_process.execFile`) | Yes | Standard tmux session `minecraft` preserved for operator attach. |
| **Minecraft** | State Tracking | `data/bot_state.json` (`intentional_stop`) | `ServerStateManager` | Yes | Atomic JSON updates prevent false crash alerts. |
| **Minecraft** | Auto-Restart Recovery | Crash watcher loop in `Management` | `MinecraftService` crash recovery loop | Yes | Auto-restarts on unexpected crash up to max limit (3). |
| **Minecraft** | Graceful Shutdown | `rcon stop` + log wait + timeout | `MinecraftService.stop()` / `TmuxServerManager.stop()` | Yes | Graceful RCON stop with 60s timeout fallback to kill. |
| **Minecraft** | RCON Management | `rcon_cmd` with retry | `RconService` (`rcon-client`) | Yes | Persistent client with automatic reconnect on drop. |
| **Minecraft** | Log Streaming | `tail -F` + async queues | `LogDispatcher` (`EventEmitter` + rolling buffer) | Yes | Single tail fan-out with `waitForPattern` helper. |
| **Backups** | Archive Engine | `tar` + `zstd -19` excluding `session.lock` | `BackupService.createBackup()` | Yes | Preserves exact archive format (`.tar.zst`). |
| **Backups** | Local Retention | 7-day age-based pruning in `auto/` | `BackupService.enforceLocalRetention()` | Yes | Auto backups older than retention deleted, custom kept. |
| **Backups** | NAS Shipping | `rsync -avz -e ssh` to remote server | `BackupService.shipToNas()` | Yes | StrictHostKeyChecking=no, BatchMode=yes, ConnectTimeout=10. |
| **Backups** | NAS Retention | 30-day remote SSH pruning | `BackupService.enforceNasRetention()` | Yes | Isolated SSH removal runs only on successful transfer. |
| **Backups** | Task Scheduling | Background task checking HH:MM | `TaskScheduler` (`src/backups/scheduler.ts`) | Yes | Minute-level cron checks with date string deduplication. |
| **Security** | Discord Account Linking | `MCLinkManager` (`data/mc_links.json`) | `LinkService` (`src/security/link.service.ts`) | Yes | Case-insensitive MC name mapping, anti-theft re-linking. |
| **Security** | Offline Anti-Impersonation| `JoinGuard` (6-char code on kick screen) | `JoinGuardService` (`src/security/join-guard.service.ts`)| Yes | Fail-closed Mojang lookup, 5m code expiry, 60s cooldown. |
| **Security** | Grace Windows | 30m verify grace, 12h disconnect grace | `LinkService.isWithinGrace()` | Yes | Seamless reconnect without verification fatigue. |
| **Security** | Collision Protection | Session duplicate detection + DM alert | `JoinGuardService.handleCollision()` | Yes | Real player granted emergency grace, DM alert sent. |
| **External** | Mojang API | `mojang.py` username to UUID | `MojangService` (`src/integrations/mojang.service.ts`) | Yes | Fail-closed premium verification, rate-limit safe. |
| **External** | Modrinth Search | `modrinth.py` search + version lookup | `ModrinthService` (`src/integrations/modrinth.service.ts`) | Yes | Custom User-Agent header, project facets filter. |
| **External** | Playit Integration | `playit.py` CLI claim + API tunnels | `PlayitService` (`src/integrations/playit.service.ts`) | Yes | 2-hour TTL cached address resolution. |
| **External** | Dynamic Versions | `version_fetcher.py` (Paper/Vanilla) | `VersionService` (`src/integrations/version.service.ts`) | Yes | PaperMC v3 Fill API + static fallback matrix. |
| **External** | Dynamic JRE | `jre_manager.py` (8/16/17/21) | `JreManager` (`src/integrations/jre.service.ts`) | Yes | Automatically maps MC version to installed system JRE. |
| **Discord** | Slash Commands | 18+ slash commands in `cogs/` | `src/discord/commands/*` | Yes | All commands mapped to decoupled service calls. |
| **Discord** | Interactive Control Panel | Sticky embed with Start/Stop/Restart/Status | `ControlPanelComponent` | Yes | Ephemeral responses, permission-guarded buttons. |
| **Discord** | Channel Restriction | `#commands` channel check in `bot.py` | `PermissionManager.isChannelAllowed()` | Yes | Disallows commands in wrong channels with admin bypass. |
| **Discord** | Role Hierarchy | Permission decorators mapped to roles | `PermissionManager.hasRole()` | Yes | Admin / Mod / Whitelist / Anyone hierarchical access. |
| **Discord** | Dynamic Help | `/help` categorized by user role | `createHelpCommands()` | Yes | Filters commands visible based on caller permissions. |
| **Discord** | Presence Updater | 30s loop in `bot.py` | `DiscordBot.startPresenceLoop()` | Yes | Shows Online / Starting / Crashed / Offline states. |
| **Testing** | Simulation Mode | `--simulate` / `MockServerManager` | `MockServerManager` + `app.ts` `--simulate` | Yes | Full headless simulation with zero host side-effects. |
