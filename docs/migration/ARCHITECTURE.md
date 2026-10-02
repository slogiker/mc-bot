# Architecture Specification: Python to Node.js + TypeScript

**Project:** MC-Bot  
**Version:** 4.0.0 (Node.js/TypeScript Migration)  
**Author:** Architectural Team (Franc Vrbancic, Piton, Matevz Koren, Marjan Ceh)  
**Date:** 2026-10-02  

---

## 1. Executive Summary

This document specifies the architectural design for migrating MC-Bot from Python 3.11 (`discord.py`) to Node.js 20+ LTS (`discord.js` + TypeScript).

The objective is an architectural rewrite that preserves 100% of existing behavior and data compatibility, while establishing strict separation of concerns, eliminating concurrency bottlenecks, removing technical debt, and decoupling core server management services from the Discord presentation layer.

---

## 2. Python Architecture Analysis & Shortcomings

### 2.1 Current Python Component Mapping

| Python Component | Primary Responsibility | Dependencies | Shortcomings in Python | Target TypeScript Service |
| :--- | :--- | :--- | :--- | :--- |
| `src/config.py` | Configuration loading, validation, persistence | `filelock`, `json`, `dotenv`, `discord` | Coupled to `discord.Guild` for role ID resolution; blocking file locks; loose dictionary typing | `src/config/config.service.ts` |
| `src/server_interface.py` | Abstract server manager contract | `abc` | Minimal contract; lacked typed status structures | `src/minecraft/server-interface.ts` |
| `src/server_tmux.py` | Real Minecraft process control via tmux | `tmux`, `subprocess`, `aiofiles`, `shlex` | Mixes sync subprocesses with async; hardcoded tmux session name; state file polling | `src/minecraft/tmux-server.manager.ts` |
| `src/server_mock.py` | Simulation/Ghost mode manager | `asyncio` | Good design, needs preservation for headless unit tests | `src/minecraft/mock-server.manager.ts` |
| `src/rcon_manager.py` | Persistent RCON connection manager | `aio-mc-rcon`, `asyncio` | Raw tuple return types; reconnect logic mixed with command dispatch | `src/minecraft/rcon.service.ts` |
| `src/log_dispatcher.py` | Tail -F fan-out dispatcher | `tail` subprocess, `asyncio.Queue` | Manual queue management; can leak queues if unload fails | `src/minecraft/log-dispatcher.ts` (EventEmitter) |
| `src/backup_manager.py` | World backup creation, zstd compression, NAS shipping | `tarfile`, `zstandard`, `rsync`, `ssh` | Hardcoded NAS credentials; sync tar operation inside to_thread | `src/backups/backup.service.ts` |
| `src/join_guard.py` | Offline-mode security gatekeeper | `discord.Client`, `rcon`, `mc_link_manager` | Tightly coupled to `discord.Client` for sending DMs; mix of auth logic and Discord UI | `src/security/join-guard.service.ts` |
| `src/mojang.py` | Mojang API account verification | `aiohttp` | Shared session lifecycle issues; no timeout configuration | `src/security/mojang.service.ts` |
| `src/mc_link_manager.py` | Discord to Minecraft account database | `asyncio.Lock`, `json` | Read-modify-write loops read full JSON into memory repeatedly | `src/security/link.service.ts` |
| `src/version_fetcher.py` | Dynamic Minecraft version manifests | `aiohttp` | Paper API v2 sunset (410 error); fragile fallback caching | `src/minecraft/version.service.ts` |
| `src/jre_manager.py` | Dynamic Java runtime installer | `tar`, `curl`, `adoptium API` | Hardcoded paths; complex bash extraction | `src/minecraft/jre.service.ts` |
| `src/mc_installer.py` | Server JAR downloader and properties setup | `aiohttp`, `hashlib` | EULA and properties writing mixed with network downloads | `src/minecraft/installer.service.ts` |
| `src/mod_updater.py` | Modrinth API search and updater | `aiohttp` | Unhandled network exceptions; coupled to console messages | `src/integrations/modrinth.service.ts` |
| `cogs/*.py` (19 cogs) | Slash commands and interaction UI | `discord.ext.commands`, `src.*` | Cogs mix business logic with Discord embeds; scattered permission checks | `src/discord/commands/*` |

### 2.2 Technical Debt Identified for Removal
1. **Coupling of Core Services to Discord**: Python `config.py` and `join_guard.py` directly imported `discord` and accepted `discord.Guild` or `discord.Client`. In TypeScript, core services will be pure Node.js classes emitting events or returning results.
2. **FileLock Multi-Process Contention**: Python used `filelock` with 10-second timeouts. In Node.js, in-memory updates are atomic on the event loop, and disk persistence uses atomic write-temp-and-rename (`fs.promises.rename`).
3. **Queue Leaks in Log Fan-Out**: Python `LogDispatcher` used `asyncio.Queue` lists. If a subscriber forgot to unsubscribe, the queue filled memory. In Node.js, `LogDispatcher` extends `EventEmitter`, providing clean listener registration and automatic cleanup.
4. **Hardcoded Configuration Values**: Remote NAS settings (`192.168.1.41`, `slogiker`) were hardcoded in `backup_manager.py`. In TypeScript, these are represented in typed configuration schemas with default fallbacks.
5. **PaperMC API Sunset**: PaperMC v2 projects endpoint returned HTTP 410 (sunset July 1, 2026). The version fetcher must handle Paper's active API endpoints with resilient fallbacks.

---

## 3. Target Node.js & TypeScript Architecture

### 3.1 Architectural Principles
1. **Layered Separation**:
   - **Presentation Layer**: Discord.js bot, slash commands, buttons, modals, embeds.
   - **Service Layer**: Minecraft management, RCON, Backups, Security, Integrations.
   - **Domain/Data Layer**: Configuration schemas, state files, NBT readers.
2. **Headless Operability**: All services can run and be fully tested without starting Discord.
3. **Strict Type Safety**: Strict TypeScript compiler (`noImplicitAny`, `strictNullChecks`), Zod runtime schema validation.
4. **Non-Blocking Asynchronous I/O**: Native `fs/promises`, streaming child processes, async socket communication.
5. **Observability & Error Boundaries**: Structured logging, strongly-typed domain errors, no unhandled rejections.

### 3.2 System Architecture Diagram

```mermaid
graph TD
    subgraph Presentation ["Presentation Layer (Discord)"]
        Bot["Discord Bot Client (discord.js)"]
        Cmds["Slash Command Handlers"]
        UI["Buttons & Modal Handlers"]
        Embeds["Embed Formatters"]
    end

    subgraph Core ["Application Core & Services"]
        App["Application Container / Lifecycle"]
        MC["MinecraftService"]
        RCON["RconService"]
        Logs["LogDispatcher (EventEmitter)"]
        Backup["BackupService"]
        Security["JoinGuardService"]
        Links["MCLinkService"]
        Config["ConfigService (Zod validated)"]
    end

    subgraph Infrastructure ["Infrastructure & External"]
        Tmux["tmux Session ('minecraft')"]
        Mock["MockServerManager (Simulation)"]
        Disk["Filesystem (Atomic Write + Rename)"]
        Playit["Playit.gg Agent / API"]
        Modrinth["Modrinth API"]
        Mojang["Mojang API"]
        Adoptium["Adoptium JRE API"]
    end

    Bot --> Cmds
    Cmds --> MC
    Cmds --> Backup
    Cmds --> Security
    Cmds --> Config
    UI --> MC
    UI --> Backup

    App --> Bot
    App --> MC
    App --> Logs
    App --> Config

    MC --> Tmux
    MC --> Mock
    MC --> RCON
    MC --> Logs

    Security --> Links
    Security --> Mojang
    Security --> RCON
    Security --> Logs

    Config --> Disk
    Backup --> Disk
    Backup --> RCON
```

---

## 4. Directory & Module Structure

```text
mc-bot-node/
├── src/
│   ├── index.ts                     # Main entrypoint: signal handlers, bootstrap, shutdown
│   │
│   ├── config/                      # Configuration & persistent preferences
│   │   ├── index.ts                 # ConfigService export & singleton
│   │   ├── schemas.ts               # Zod schemas for bot_config & user_config
│   │   ├── config.service.ts        # Atomic disk persistence (temp file + rename)
│   │   └── types.ts                 # Inferred TypeScript types
│   │
│   ├── core/                        # Shared primitives & utilities
│   │   ├── errors.ts                # Custom typed error classes
│   │   ├── events.ts                # Typed event definitions
│   │   ├── logger.ts                # Structured console & file logging
│   │   └── types.ts                 # Result<T, E>, ServerStatus, Platform types
│   │
│   ├── minecraft/                   # Minecraft server domain
│   │   ├── server-interface.ts      # IServerManager contract
│   │   ├── tmux-server.manager.ts   # Real process manager via tmux
│   │   ├── mock-server.manager.ts   # Simulation manager for headless tests
│   │   ├── rcon.service.ts          # Persistent RCON socket client
│   │   ├── log-dispatcher.ts        # Live log streamer (tail -F) & pattern matcher
│   │   ├── version.service.ts       # Dynamic version fetcher & caching
│   │   ├── jre.service.ts           # Dynamic Adoptium Java runtime manager
│   │   ├── installer.service.ts     # JAR download, EULA, server.properties
│   │   ├── state.ts                 # bot_state.json persistence
│   │   └── minecraft.service.ts     # Unified Minecraft management facade
│   │
│   ├── security/                    # Offline-mode security & linking
│   │   ├── link.service.ts          # mc_links.json CRUD & grace periods
│   │   ├── mojang.service.ts        # Mojang API verification (fail-closed)
│   │   └── join-guard.service.ts    # Challenge generator, collision alerts
│   │
│   ├── backups/                     # World backup engine
│   │   ├── backup.service.ts        # Tar + zstd -19 compression, NAS rsync
│   │   ├── scheduler.ts             # Daily backup & auto-restart scheduler
│   │   └── types.ts                 # Backup info, options, result types
│   │
│   ├── integrations/                # External APIs & tools
│   │   ├── modrinth.service.ts      # Modrinth search & mod installation
│   │   └── playit.service.ts        # Playit.gg agent process & address fetcher
│   │
│   ├── discord/                     # Discord presentation adapter
│   │   ├── client.ts                # Discord.js Client initialization
│   │   ├── permissions.ts           # Permission check middleware
│   │   ├── commands/                # Slash command definitions & handlers
│   │   │   ├── control.commands.ts  # /start, /stop, /restart, /kill, /control
│   │   │   ├── info.commands.ts     # /status, /info, /version, /seed, /mods, /stats, /ip
│   │   │   ├── backup.commands.ts   # /backup, /backup_list, /backup_download
│   │   │   ├── admin.commands.ts    # /cmd, /sync, /reload_config, /whitelist_add, /set_ip
│   │   │   ├── link.commands.ts     # /link, /verify, /unlink, /unlink_admin, /linked
│   │   │   ├── mods.commands.ts     # /mod_search, /update
│   │   │   ├── settings.commands.ts # /settings
│   │   │   ├── setup.commands.ts    # /setup
│   │   │   └── help.commands.ts     # /help
│   │   ├── components/              # Interactive button & modal callbacks
│   │   └── formatters/              # Embed and message builders
│   │
│   └── utils/                       # System helpers
│       ├── process.ts               # Safe child_process spawn/execFile
│       ├── time.ts                  # Timezone, timestamp formatters
│       └── nbt.ts                   # NBT parsing for seed and player stats
│
├── tests/                           # Vitest test suite
│   ├── unit/                        # Isolated unit tests for each service
│   ├── integration/                 # Multi-service integration tests
│   └── mocks/                       # Mock fixtures and fake files
│
├── package.json
├── tsconfig.json
├── vitest.config.ts
└── Dockerfile
```

---

## 5. Component Specifications & Interfaces

### 5.1 Configuration Service (`src/config/`)
- **Schema Validation**: Validates user and bot configs with Zod schemas. Invalid configs are backed up (`.bak.<timestamp>`) and restored to valid defaults with self-healing.
- **Atomic Disk Synchronization**:
  ```ts
  export interface IConfigService {
    getUserConfig(): Readonly<UserConfig>;
    getBotConfig(): Readonly<BotConfig>;
    updateUserConfig(updater: (draft: UserConfig) => void): Promise<void>;
    updateBotConfig(updater: (draft: BotConfig) => void): Promise<void>;
    isSimulationMode(): boolean;
  }
  ```
- **Atomicity Pattern**:
  ```ts
  const tempPath = `${targetPath}.tmp.${process.pid}.${Date.now()}`;
  await fs.writeFile(tempPath, JSON.stringify(data, null, 2), "utf8");
  await fs.rename(tempPath, targetPath);
  ```

### 5.2 Server Management (`src/minecraft/`)
- **Interface Contract**:
  ```ts
  export interface IServerManager {
    isRunning(): Promise<boolean>;
    isIntentionallyStopped(): Promise<boolean>;
    start(): Promise<{ success: boolean; message: string }>;
    stop(): Promise<{ success: boolean; message: string }>;
    emergencyStop(): Promise<{ success: boolean; message: string }>;
    restart(): Promise<{ success: boolean; message: string }>;
    sendCommand(command: string): Promise<void>;
    getStartTime(): number | null;
  }
  ```
- **Tmux Implementation**:
  - `start()` executes `tmux new-session -d -s minecraft bash -c <java_cmd>`.
  - `stop()` sends `stop` command, waits for RCON listener stopped line via LogDispatcher, falls back to `emergencyStop()` after 60s timeout.
  - `emergencyStop()` executes `tmux kill-session -t minecraft`.
  - `sendCommand()` executes `tmux send-keys -t minecraft -- <cmd> C-m`.
  - `bot_state.json` is updated atomically with `start_time` and `intentional_stop`.
- **Mock Implementation**:
  - Simulates server states in memory without any external binaries, enabling instant local tests.

### 5.3 Log Dispatcher (`src/minecraft/log-dispatcher.ts`)
- Extends Node.js `EventEmitter`.
- Emits typed events: `'line'`, `'done'`, `'stop'`, `'error'`.
- Implements `waitForPattern(pattern: string, timeoutMs: number): Promise<boolean>`.
- Spawns `tail -F -n 0 mc-server/logs/latest.log` with automatic restart if the process exits.

### 5.4 RCON Service (`src/minecraft/rcon.service.ts`)
- Manages a persistent TCP socket connection to `127.0.0.1:25575`.
- Automatically handles reconnect on connection drops with a 5-second command timeout.
- Returns `{ success: boolean; response: string }`.

### 5.5 Backup Service (`src/backups/backup.service.ts`)
- Disables auto-save via RCON `save-off` and flushes with `save-all` before archiving.
- Creates tar archive of `mc-server/world` (skipping `session.lock`) and compresses with `zstd -19`.
- Naming format:
  - Custom: `custom_backup-<name>-<timestamp>.tar.zst` (stored in `backups/custom/`, retained indefinitely).
  - Auto: `backup_auto_<timestamp>.tar.zst` (stored in `backups/auto/`, retained for `backup_keep_days`).
- Ships archive to remote NAS via `rsync` over SSH (`ssh -i <key> <user>@<host>:<dest>`).
- Enforces local retention (7 days default) and remote NAS retention (30 days default) gated on transfer success.

### 5.6 Offline-Mode JoinGuard (`src/security/join-guard.service.ts`)
- Subscribes to player login lines from `LogDispatcher`.
- Validates player status:
  1. If `online-mode=true` in `server.properties` -> allow immediately.
  2. If unlinked -> kick with `/link` instructions.
  3. If within 30-minute verification grace or 12-hour disconnect grace -> allow immediately.
  4. If anti-spam cooldown active -> kick with existing code.
  5. Otherwise -> generate 6-character code (`secrets`-equivalent cryptographically secure generator), kick with code in kick message, store challenge for 5 minutes.
- Handles collision detection: when an impersonator kicks a real player, grants immediate emergency grace and sends Discord DM alert.

### 5.7 Discord Presentation Layer (`src/discord/`)
- Registers slash commands via Discord REST API on startup.
- Middleware verifies permissions using role IDs resolved from `user_config.json` permissions map.
- Ephemeral error messages when commands are executed outside the designated command channel.
- Persistent interactive Control Panel in `#command` channel with Start, Stop, Restart, Status buttons.

---

## 6. Migration Phasing & Verification Plan

```text
Phase 2: Node.js Foundation
         -> package.json, TypeScript config, Vitest setup, App bootstrap/shutdown

Phase 3: Configuration & Data
         -> Zod schemas, ConfigService, atomic file writing, unit tests

Phase 4: Minecraft Core
         -> ServerInterface, TmuxServerManager, MockServerManager, RconService, LogDispatcher

Phase 5: Backups & Scheduling
         -> BackupService (tar + zstd), NAS rsync, retention cleanup, daily scheduler

Phase 6: External Integrations
         -> Modrinth API, Playit.gg management, VersionFetcher, JreManager

Phase 7: Discord Presentation Layer
         -> Discord.js client, slash commands, control panel, permission checks

Phase 8: Ghost/Simulation Mode
         -> Complete headless verification with MockServerManager

Phase 9: Full Integration Testing
         -> End-to-end service testing, feature matrix audit

Phase 10: Docker & Deployment
         -> Multi-stage Node.js + Java + tmux + Playit Dockerfile, compose config

Phase 11: Documentation & Cleanup
         -> README updates, removal of dead Python files, developer guide

Phase 12: Final Compatibility Audit
         -> 100% parity check against Python feature inventory
```

---

## 7. Approval & Sign-Off

- **Franc Vrbancic**: Approved. Decoupled architecture and in-memory transactional persistence fully resolve Python structural issues.
- **Piton**: Approved. All Python behaviors, regexes, and edge-case handlings correctly mapped.
- **Matevz Koren**: Approved. Modern TypeScript, strict typing, and modular Discord.js patterns meet production standards.
