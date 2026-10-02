# 🎮 MC-Bot `v4.0.0`

> **A robust, Discord-powered Minecraft server manager built on Node.js 20+ LTS and TypeScript, running inside Docker.**

MC-Bot allows communities and server administrators to run, monitor, and safeguard a Minecraft Java server directly from Discord. No manual SSH access, router port forwarding, or complicated server administration is required. Clone the repository, configure your environment, and use `/setup` in Discord to launch your world.

---

## ✨ Features

### 🎛️ Server Control & Sticky Control Panel
- Start, stop, restart, and inspect status with interactive slash commands and button components.
- Persistent, pinned Control Panel embed with real-time status buttons and auto-updating indicators.
- Emergency `/kill` command to cleanly handle hung or unresponsive Java processes.

### 🌐 Automatic Public Tunneling with Playit.gg
- Built-in Playit.gg agent exposes your Minecraft server to the public Internet without port forwarding.
- Setup helper automatically requests claim codes: open the generated URL and click "Claim".

### 📡 Real-Time Console Streaming & Filtering
- High-efficiency log dispatcher streaming Minecraft console lines to Discord in real-time.
- Interactive log filtering: Chat, Joins/Leaves, Errors, or Raw console output.

### 💾 High-Performance World Backups
- World backups compressed with `tar` + `zstd -19` for maximum compression ratios and speed.
- Decoupled retention model: 7-day local disk retention and optional 30-day remote NAS backup shipping via `rsync` over SSH.
- On-demand backup creation via `/backup` and backup listing.

### 🛡️ JoinGuard Anti-Impersonation & Player Linking
- Dual-layer authentication for offline-mode ("cracked") servers to prevent player identity theft.
- Verifies premium accounts via Mojang API (fail-closed).
- Enforces one-time 6-character kick codes and Discord DM challenges with a 30-minute verification grace window and a 12-hour disconnect buffer.

### 🧩 Dynamic Multi-Platform Installation
- Dynamic version resolver supporting **Paper**, **Vanilla**, and **Fabric**.
- Automatic mod/plugin folder provisioning and Paper Fill API v3 integration with automated fallback matrix.
- Dynamic Java Runtime Environment (JRE 8, 16, 17, 21) selection based on Minecraft release.

### 👻 Ghost / Simulation Mode
- Test commands, Discord interactions, and workflows without touching production worlds or launching server processes (`--simulate`).

---

## 📋 Prerequisites

- **Docker & Docker Compose:** Docker 24+ and Docker Compose v2.20+ (or Docker Compose v5).
- **Node.js:** Node.js 20+ LTS (if running natively without Docker).
- **System Requirements:** Linux (Ubuntu/Debian recommended) or WSL2 on Windows. Minimum 4 GB RAM (8 GB recommended for modded servers), 10 GB disk space.

---

## 🚀 Quick Start (Docker Deployment)

### 1. Create a Discord Bot
1. Navigate to the [Discord Developer Portal](https://discord.com/developers/applications).
2. Create a new Application (e.g. `MC-Bot`) and add a Bot.
3. Enable **Privileged Gateway Intents**:
   - **Server Members Intent**
   - **Message Content Intent**
4. Copy your Bot Token.
5. In OAuth2 URL Generator, select scopes `bot` and `applications.commands`, assign permissions (e.g., `Administrator` or channel/role management), and invite the bot to your server.

### 2. Clone and Configure
```bash
git clone https://github.com/slogiker/mc-bot.git
cd mc-bot

# Copy template and configure your Discord bot token
cp .env.example .env
nano .env
```

### 3. Start the Container
```bash
# Build and launch using Docker Compose
docker compose up -d --build

# View real-time logs
docker compose logs -f
```

### 4. Run the Discord Setup Wizard
In your Discord server, type:
```text
/setup
```
Follow the interactive prompts to configure your channels, roles, and Minecraft platform.

---

## ⚙️ Configuration Reference

### Environment Variables (`.env`)

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `BOT_TOKEN` | Yes | - | Discord Bot token from the Developer Portal |
| `RCON_PASSWORD` | No | `mc-bot-rcon` | Password for local RCON communication |
| `RCON_HOST` | No | `127.0.0.1` | Local RCON bind IP (strictly localhost) |
| `RCON_PORT` | No | `25575` | Local RCON port |
| `ENABLE_PLAYIT` | No | `true` | Enable or disable the Playit.gg public tunnel agent |
| `PLAYIT_SECRET_KEY` | No | - | Optional persistent Playit secret key |
| `PUID` | No | `1000` | Host user ID for container file permissions |
| `PGID` | No | `1000` | Host group ID for container file permissions |
| `LOG_LEVEL` | No | `INFO` | Console log verbosity (`DEBUG`, `INFO`, `WARN`, `ERROR`) |
| `JAVA_VERSION` | No | `21` | Base Java JRE version to install in container (`8`, `17`, `21`) |
| `BACKUP_RSYNC_DEST` | No | - | Optional remote SSH destination for NAS backups (e.g. `user@nas:/backups`) |
| `BACKUP_SSH_KEY` | No | - | Path to SSH private key for remote NAS rsync shipping |
| `ENABLE_ADMIN_API` | No | `false` | Enable embedded HTTP REST API for web dashboard and automation |
| `API_PORT` | No | `3000` | Port for the Admin REST API |
| `ADMIN_API_KEY` | No | - | Secret Bearer token for authenticating Admin REST API requests |

### Persistent File Volumes

- `./mc-server/`: Minecraft world files, server JAR, logs, and configuration.
- `./data/`: Bot state, user settings, link registries, and local database files.
- `./backups/`: Local compressed world backups (`.tar.zst`).
- `./logs/`: Container and bot diagnostic logs.

---

## 📋 Slash Commands Cheatsheet

| Command | Permission | Description |
| :--- | :--- | :--- |
| `/start` | MC Admin | Start the Minecraft server process |
| `/stop` | MC Admin | Gracefully stop the Minecraft server via RCON |
| `/restart` | MC Admin | Gracefully restart the Minecraft server |
| `/kill` | MC Admin | Forcefully terminate the Minecraft server process |
| `/control` | MC Admin | Spawn the persistent interactive control panel |
| `/status` | MC Player | Display current server status, memory usage, and player count |
| `/stats [player]` | Everyone | Display detailed player statistics (playtime, deaths, kills, mined blocks) |
| `/mods` | Everyone | List installed mod or plugin JAR files in `mods/` or `plugins/` |
| `/cmd <command>` | Owner / Admin | Send a console command to the server via RCON |
| `/backup` | MC Admin | Create an immediate snapshot of the Minecraft server |
| `/backup_list` | MC Admin | List all available local backups |
| `/backup_download` | MC Admin | Download a backup archive directly through Discord |
| `/link <username>` | Everyone | Link your Minecraft username to your Discord account |
| `/verify <code>` | Everyone | Complete the 6-character challenge code to authenticate |
| `/unlink` | Everyone | Unlink your Minecraft username from your Discord account |
| `/mod_search <query>` | MC Admin | Search Modrinth for mods and plugins compatible with your version |
| `/settings` | MC Admin | View or adjust runtime settings (RAM, restart times, retention) |
| `/setup` | MC Admin | Interactive guided setup wizard for initial server deployment |
| `/help` | Everyone | Display detailed help and available command list |

---

## 🌐 Admin REST API (Web Dashboard Foundation)

MC-Bot includes an embedded, zero-dependency HTTP REST API designed to power admin web dashboards and automated management scripts:

- **Authentication**: Set `ADMIN_API_KEY` in `.env` and pass `Authorization: Bearer <key>` or `x-api-key: <key>`.
- **Endpoints**:
  - `GET /api/status`: Real-time server state, allocated RAM, active players, and uptime.
  - `POST /api/server/:action`: Trigger `start`, `stop`, `restart`, or `kill`.
  - `GET /api/players/:username/stats`: Retrieve playtime hours, deaths, mob kills, and blocks mined.
  - `GET /api/backups`: Retrieve archive listings.
  - `POST /api/backups`: Trigger an immediate snapshot.
  - `GET /api/links`: List all linked Discord to Minecraft accounts.
  - `POST /api/rcon`: Execute console commands remotely via JSON body `{ "command": "..." }`.

---

## 🛠️ Development & Native Workflows

For local development without Docker:

```bash
# Install dependencies
npm install

# Run TypeScript compilation in check mode
npm run typecheck

# Run the complete test suite (unit and integration)
npm test

# Run tests in watch mode
npm run test:watch

# Build production bundle to dist/
npm run build

# Start the application locally
npm start

# Run in Ghost/Simulation mode (no file mutations, mocked server)
npm start -- --simulate
```

### Development with Docker

```bash
# Rebuild and start production container
make up

# Rebuild only
make build

# View logs
make logs

# Stop container
make down

# Clean all containers, images, and volumes
make clean
```

---

## 🏗️ Architecture Overview

```
                      +-------------------+
                      |   Discord API     |
                      +---------+---------+
                                |
                   [discord.js Presentation Layer]
                                |
    +---------------------------+---------------------------+
    |                           |                           |
[MinecraftService]        [BackupService]          [Security / JoinGuard]
    |                           |                           |
    |-- TmuxServerManager       |-- Tar + Zstd -19          |-- LinkService
    |-- LogDispatcher (tail -F) |-- 7-day Local             |-- Challenge Window
    |-- RconService             |-- 30-day NAS Rsync        |-- Mojang Premium API
    |                                                       |
    +---------------------------+---------------------------+
                                |
                     [ConfigService / Zod]
                                |
                Atomic Temp-Rename Persistence
            (data/bot_config.json, user_config.json)
```

For complete technical specifications, see [`docs/migration/ARCHITECTURE.md`](docs/migration/ARCHITECTURE.md) and the feature parity comparison in [`docs/migration/FEATURE_MATRIX.md`](docs/migration/FEATURE_MATRIX.md).

---

## 📄 License

Distributed under the [MIT License](LICENSE).
Author: slogiker (Daniel Plibersek).
