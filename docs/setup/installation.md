# Install MC-Bot v4

## Requirements

- Docker Engine and Docker Compose for the standard deployment.
- A Discord bot application invited to the intended guild with the `bot` and `applications.commands` scopes. Enable the gateway intents listed in the [README](../../README.md).
- A Java runtime compatible with your chosen Minecraft version. Set `JAVA_VERSION` before building the image if the default is unsuitable. Minecraft 26.4, including Fabric 26.4, uses Java 25. For Docker, set `JAVA_VERSION=25` in `.env` and rebuild before installation.
- A Minecraft server directory with enough free space for the world and backups. On an upgrade, stop writing to the world before making a copy of it.

## First launch

1. Clone the repository and copy `.env.example` to `.env`.
2. Fill in the Discord bot token and RCON password. Use a unique value for RCON. Leave RCON accessible only to the bot.
3. Set `DISCORD_FULL_COMMANDS=true` to enable setup. To enable the dashboard, generate an operator key, for example with `openssl rand -hex 32`, and set `ADMIN_API_KEY` to that value.
4. Run `docker compose up -d --build mc-bot` and check `docker compose logs -f mc-bot`.
5. In Discord, run `/setup channels` and then `/setup install` with the platform and version. For the latest stable Fabric release, select `type:fabric` and enter `version:latest`. Fill in optional Java and world settings as needed.
6. Run `/start` from Discord or the owner dashboard. Confirm that the Minecraft console reports the server is ready and verify a Minecraft client can connect.
7. Set `DISCORD_FULL_COMMANDS=false` and recreate the container to show the seven-command everyday menu.

## Owner dashboard

Open `http://127.0.0.1:3000` on the host. Enter the key from `ADMIN_API_KEY`. To connect from another computer through the host’s SSH service, run `ssh -L 3000:127.0.0.1:3000 user@server` and open that URL on your computer. Substitute your configured `API_PORT` when needed.

The dashboard is designed for local operator access. The default Compose mapping publishes to host loopback. Keep the dashboard and RCON outside the Minecraft port forward and Playit tunnel.

## Existing worlds

Back up `mc-server/`, `data/`, `backups/`, and `.env` separately. Reproduce the intended upgrade on a copy. Note the world folder configured by `level-name`, the Java version, the platform, and any plugins or mods. Preserve those values and verify the resulting configuration before starting the world under v4. Review the [v4 acceptance checklist](../../V4-MILESTONE.md) for migration steps that have been verified and work still pending.

To roll back, stop the v4 container and restore your copied configuration, image, and world data before starting the older deployment. An older Minecraft version can reject a world saved by a newer version.
