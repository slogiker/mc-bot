# Operator command reference

## Default Discord commands

| Command | Purpose |
| --- | --- |
| `/start` | Start the Minecraft server. |
| `/stop` | Stop the Minecraft server. |
| `/restart` | Restart the Minecraft server. |
| `/status` | See the server state, join address, version, and active players. |
| `/info` | See the join address, Minecraft version, and server platform. |
| `/players` | List online players. |
| `/help` | List the registered commands available to you. |

Server controls require administrator access. The configured guild and command channel apply to Discord interactions.

## Setup and advanced commands

Set `DISCORD_FULL_COMMANDS=true` and recreate the bot container to register the full command set.

| Area | Commands |
| --- | --- |
| Initial setup | `/setup channels`, `/setup install` |
| Status and details | `/ip`, `/version`, `/seed`, `/stats`, `/mods` |
| Server controls | `/control`, `/kill`, `/cmd` |
| Minecraft logs | `/logs [filter]` (private; administrator access; default, chat, errors, joins, or raw) |
| Backup management | `/backup`, `/backup_list`, `/backup_download` |
| Admin and settings | `/settings view`, `/settings ram`, `/settings backup_time`, `/settings restart_time`, `/whitelist_add`, `/set_ip`, `/sync`, `/reload_config` |
| Account linking | `/link`, `/verify`, `/unlink`, `/linked`, `/unlink_admin` |
| Mod discovery and versions | `/mod_search` (filtered to the installed platform), `/update` (installed version plus newest published release) |

`/setup channels` creates or reuses the configured categories, channels, and roles. `/setup install` accepts a Minecraft version, platform, difficulty, seed, player limit, view distance, whitelist setting, and Java heap. Stop Minecraft before replacing its server software.

## Host commands

Run these from the project checkout.

| Task | Command |
| --- | --- |
| Start the bot | `docker compose up -d mc-bot` |
| Logs | `docker compose logs -f mc-bot` |
| Restart with maintenance handling | `bash install/install.sh restart` |
| Update and rebuild | `bash install/install.sh update` |
| Archive the active world | `bash install/install.sh delete-world` |

World archival stops the bot and moves the configured dimension directories into a `world-archive-*` directory within the server directory. The old command name is retained for existing operators. To restore an archived world, stop the server and move its dimension directories back into place before starting Minecraft. Preserve any newer replacement world separately.
