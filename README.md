# MC-Bot v4

MC-Bot manages a Minecraft Java server from a lightweight, host-local dashboard and Discord. The bot, web client, maintenance CLI, and test suite use TypeScript. The standard deployment runs Node.js 24 and Minecraft in Docker.

## What you can do

- **Overview:** Start, stop, and restart Minecraft. See the server version, configured Java heap, join address, and player count.
- **Players:** See who is online and inspect saved statistics, inventory, armor, offhand, Ender Chest, and item NBT. The inspector is read-only.
- **World:** Browse saved Anvil chunks by dimension and region. The grid updates as Minecraft saves the world.
- **Backups:** Run a manual backup and see archive history. Set daily backup time and retention in Settings.
- **Settings:** Change Java heap, daily restart time, backup scheduling, and the join address override.
- **Discord:** Use `/start`, `/stop`, `/restart`, `/status`, `/info`, `/players`, and `/help` for everyday control.

See the [v4 milestone](V4-MILESTONE.md) for what has been verified and which work remains before release.

## Quick start

1. Create a bot in the [Discord Developer Portal](https://discord.com/developers/applications). Enable the Server Members and Message Content gateway intents. Invite it with the `bot` and `applications.commands` scopes.
2. Clone this repository and copy `.env.example` to `.env`. Configure your Discord token, a unique RCON password, and `DISCORD_FULL_COMMANDS=true` to enable setup.
3. Set `ADMIN_API_KEY` to a separate secret to enable the dashboard. On the host, open `http://127.0.0.1:3000` and enter that key.
4. Start the bot with `docker compose up -d --build mc-bot`. Run `/setup channels` and `/setup install` in Discord. Set `JAVA_VERSION=25` and rebuild the image for Fabric 26.4.
5. Start Minecraft from Discord or the dashboard. Once setup is complete, set `DISCORD_FULL_COMMANDS=false` and recreate the container to show the everyday command menu.

The dashboard port is published on host loopback. From another machine, use an SSH local forward to reach it. Minecraft continues to use its game port or tunnel. See [installation and upgrades](docs/setup/installation.md) for environment and rollback instructions.

Existing bot settings and account links are imported into SQLite on first start. Keep a copy of `data/`, `mc-server/`, and `.env` before upgrading. The [developer guide](docs/developer_guide.md#sqlite-storage) explains which files to preserve and how a rollback works.

## Develop and test

Use Node.js 24+, `zstd`, and a local test checkout.

```bash
npm ci
npm run build
npm test
```

With a compatible Java runtime, `npm run test:vanilla` downloads an official Minecraft server JAR and checks the datapack, RCON, and region reader in a disposable loopback world. Run `npm run test:fabric` with Java 25 to exercise the pinned Minecraft 26.4 Fabric fixture.

GitHub Actions runs the build and tests on branches and pull requests. After the maintainer accepts the release, tag the tested commit with a version matching `package.json`, such as `v4.0.0`, and push the annotated tag. The release workflow verifies the tag and publishes once the checks pass.

## Guides

- [Installation and upgrades](docs/setup/installation.md)
- [Operator commands](docs/commands.md)
- [Developer guide, API, and SQLite](docs/developer_guide.md)
- [v4 milestone and acceptance checklist](V4-MILESTONE.md)
- [Python-era documentation and history](docs/archive/python/README.md)
