# Develop MC-Bot v4

## Run the project

Run `npm ci`, `npm run build`, and `npm test` from the repository root. The test suite requires `zstd` and localhost TCP access for HTTP tests. Use `npm run dev` to launch a development instance with a built browser client. Change the working directory and configuration only when you intend to point the process at a different deployment.

Use synthetic fixtures and a disposable Minecraft installation for release checks. Application-level tests supply mock dependencies or enable simulation. Review which integrations the test exercises before configuring external credentials.

## Where changes belong

| Path | Responsibility |
| --- | --- |
| `src/app.ts` | Construct services and orchestrate startup and shutdown. |
| `src/api/` | HTTP and browser presentation, including owner authorization and the dashboard. |
| `src/discord/` | Slash commands, component interactions, and Discord permissions. |
| `src/minecraft/` | Server lifecycle, RCON, telemetry, world reads, and native player statistics. |
| `src/config/` | Configuration schemas, storage, and migration. |
| `src/backups/` | Backup operations, retention, and scheduling. |
| `src/integrations/` | Server downloads, version lookup, Mojang, Modrinth, and Playit. |
| `tests/unit/` and `tests/integration/` | Focused fixtures and end-to-end service wiring. |

Use the same application service for a feature exposed through Discord and the dashboard. Keep operator secrets out of client assets and approximate the permissions of real callers when writing integration tests.

## Dashboard API

The embedded server defaults to host-local access. Send `Authorization: Bearer <operator key>` to access the admin endpoints. The browser uses that header with the entered key and clears its in-memory copy when locked. The public page shell contains the unlock form.

| Method and path | Behavior |
| --- | --- |
| `GET /api/status` | Read Minecraft state, addresses, version, memory configuration, and active players. |
| `POST /api/server/{start,stop,restart,kill}` | Request a lifecycle operation. |
| `GET /api/players/{username}/stats` | Read native player statistics and available telemetry. |
| `GET /api/world/region?dimension=overworld&x=0&z=0` | List saved chunk slots for one Anvil region. Dimension accepts `overworld`, `nether`, or `end`. |
| `GET /api/backups` | List available backup archives. |
| `POST /api/backups` | Trigger a manual backup. |
| `GET /api/links` | List account links. |
| `POST /api/rcon` | Execute a command with an operator credential. |

A region contains 32 by 32 chunks. Slot `n` is at local coordinates `n % 32` and `floor(n / 32)`. The dashboard displays occupancy based on saved region headers. Player visits and chunks that have yet to be saved are separate concepts. For the planned public read contract and release gates, see [the v4 milestone](../V4-MILESTONE.md).

## Troubleshooting

- Dashboard does not respond. Verify the bot started, `ADMIN_API_KEY` is configured, and the URL uses the configured local `API_PORT`.
- Slash commands are missing. Check the guild and token, set `DISCORD_FULL_COMMANDS=true` for setup commands, and recreate the container.
- Minecraft fails after an upgrade. Inspect bot and Minecraft logs, then verify the installed Java release, server JAR, and world version before retrying.
- The map is empty. Check the selected dimension and region coordinates against a saved world. The dashboard reads saved region files only.

[Historical Python documentation](archive/python/README.md) is available for context on old installations.

## Scoped telemetry queries

Set `TELEMETRY_READ_KEY` to a separate secret to allow local integrations to call these read-only v1 endpoints. Pass it as a bearer token. The key cannot access inventory, world regions, settings, or server actions.

- `GET /api/v1/telemetry/server` returns the server state, uptime when known, RCON availability, and sample time.
- `GET /api/v1/telemetry/players/{username}` returns native saved counters and a separate live datapack sample. A source may be unavailable, in which case its value is `null`. Playtime is in ticks. The vanilla datapack provides tracked deaths, total kills, and playtime through scoreboards. These scoreboard counters can begin later than the native world counters. For existing datapacks or plugins that maintain equivalent scoreboards, enter their objective names in Settings. Leave unavailable fields blank to use the MC-Bot objectives. The playtime objective must report ticks.

Inspect a player’s saved inventory with the owner-only `GET /api/players/{username}/inventory` route. The response includes the player file’s modification time, inventory, Ender Chest, and typed metadata from item tags or components. Inventory inspection never writes the player file.

## SQLite storage

Run Node.js 24 or newer. The first production start imports `data/user_config.json`, `data/bot_config.json`, and `data/mc_links.json` into `data/mc-bot.sqlite` in one transaction. If a data-directory config is absent, the import checks the original project-level `config.json` for fallback fields. The original JSON stays on disk. Discord IDs are imported as strings because numeric snowflakes can exceed JavaScript’s integer precision.

SQLite becomes the source of truth for bot settings and account links once the import commits. The bot, dashboard, and maintenance CLI use the database. For a database backup, stop the bot and copy the whole `data/` directory, preserving any SQLite sidecar files. For rollback to a version that uses JSON storage, restore the pre-upgrade data copy. The initial import files do not reflect settings changed after upgrading.

If an import fails, review the startup log and correct the named source file before retrying. Do not remove the database to retry a completed migration without considering changes already saved in it.

## Fabric compatibility

Setup resolves the current stable game list, a stable Fabric Loader build compatible with the selected game, and a stable installer from Fabric Meta. The release fixture pins Minecraft 26.4 and runs on Java 25. For other Minecraft builds, choose the correct Java version before running the installer.

Minecraft 26.1 and later store the standard dimensions under `dimensions/minecraft/` and player files under `players/data` and `players/stats`. The dashboard supports these paths and their legacy equivalents. This matters when comparing world data before and after the game migrates a save.

The bundled collector is available on Fabric without a companion mod. A separate companion, or another data source, can use the local read API. Future writes from companions will need a separate scoped credential and a versioned ingestion contract.
