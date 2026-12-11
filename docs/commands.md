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
| Admin and settings | `/settings view`, `/settings ram`, `/settings backup_time`, `/settings restart_time`, `/set_ip`, `/sync`, `/reload_config` |
| Account linking | `/link`, `/verify`, `/unlink`, `/linked`, `/unlink_admin` |
| Moderation | `/kick`, `/whitelist_add`, `/whitelist_remove`; see Players in the dashboard for bans, pardons, OP actions and the audit log. |
| Events | `/event_create`, `/event_list`, `/event_delete` (native Discord Scheduled Events) |
| Mod discovery and versions | `/mod_search` (filtered to the installed platform), `/update [version]` (read-only add-on compatibility preview) |

`/setup channels` creates or reuses the configured categories, channels, and roles. `/setup install` accepts a Minecraft version, platform, difficulty, seed, player limit, view distance, whitelist setting, and Java heap. Stop Minecraft before replacing its server software.

Forge 52.1.0 and NeoForge 21.1.172 are pinned fresh-install options for Minecraft 1.21.1 on Linux and Java 21. Use an empty server directory and specify 1.21.1 explicitly. Existing worlds and cross-loader conversion are not supported by this installer. The dashboard can search compatible add-ons but does not automatically install them. JAR-only replacements are blocked when mods or plugins are present; coordinated updates and full rollback are not implemented yet.

The dashboard operator key is full Minecraft console/owner-level access. Moderation history records a Discord user ID or the dashboard operator credential, not an individual dashboard user. It covers the structured actions, not commands entered through the raw console. History shows recent actions, not a complete list of currently banned players.

Event creation requires an explicit timezone on both timestamps and an external location. Deletion uses the event ID shown in the list. Give the bot appropriate event permissions in the test guild before using the commands. Legacy events are not automatically imported, and legacy 24h/1h channel reminders and role mentions are not recreated by the bot.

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
