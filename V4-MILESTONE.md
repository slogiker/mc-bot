# MC-Bot v4 milestone

**Status** · Implementation. Dashboard first, followed by API, storage, and world data.
**Delivery** · [Draft pull request #4](https://github.com/slogiker/mc-bot/pull/4) from `v4` to `main`. The maintainer runs the acceptance checklist and decides whether to merge.

This file tracks scope, implementation, tests, and decisions. Check off work only when its acceptance criteria have evidence. Record the test run, commit, or PR link alongside the completed work.

## Baseline

- The local remote-tracking ref `origin/main` is an ancestor of `rewrite/node-typescript`. At planning time the rewrite is 18 commits ahead and has uncommitted dashboard, CI, setup, and Python removal changes.
- The current bot has Discord commands, an embedded admin API, a basic host-local dashboard, an installer, and a generated telemetry datapack. The datapack currently sets up scoreboard objectives. Plan explicit production integration and migration tests for these pieces.
- The last local verification reported 75 passing TypeScript tests. Re-run the suite on the exact branch and commit submitted for review.
- Use Crafty Controller as a reference for which server tasks belong together. Create an original TypeScript interface for MC-Bot. [Crafty documentation](https://docs.craftycontrol.com/)

## Confirmed decisions

| Topic | Decision |
| --- | --- |
| Server compatibility | Vanilla-compatible datapack plus a TypeScript collector. Paper and Fabric can also use the datapack and can opt into separately distributed integrations. Where possible, support existing tools through adapters and avoid collecting the same metric twice. |
| Node runtime and database | Node.js 24 and built-in SQLite. Use the same Node major version in Docker and CI. |
| Player NBT | Player stats and inventory inspection only for v4. |
| Dashboard and API access | Host-local with an operator key. Use SSH forwarding for an operator on another machine. A future optional public mode can add HTTPS and owner sign-in. Prefer Discord, with slogiker.si credentials as a possible additional provider. |
| Supported installations | Start optional add-on verification with the latest stable Fabric combination. The current fixture targets Minecraft 26.4 on Java 25. Preserve Vanilla and older supported save layouts. |
| Release baseline | Compare against freshly fetched `origin/main`. Preserve the existing working changes and review the previous release’s behavior before opening the PR. |

## M1 · Build the dashboard first

- [ ] Replace the inline page with a small TypeScript frontend served by the bot. Keep the owner’s setup simple and define a bundle-size budget and low-memory test profile.
- [ ] Build Overview, Players, World, Backups, and Settings views, with clear connection state, recent activity, errors, and permission feedback.
- [ ] Connect start, stop, and restart to the bot’s lifecycle service. Show transitional states and prevent overlapping operations from Discord and the dashboard.
- [x] Keep the existing seven default Discord commands available as a secondary control surface with the same server state and permissions.
- [ ] Provide keyboard navigation, responsive layouts, and accessible loading, empty, stale, and offline states.
- [ ] Exercise the owner’s main workflow in a browser using a simulated server and then a disposable Minecraft server.

**Implemented** · The build emits a dependency-free browser client. Overview, Players, World, Backups, and Settings use the same local operator key. Runtime lifecycle operations reject overlapping controls. Headless Chrome exercised the owner flow against a simulated HTTP backend.

## M2 · Stabilize management and configuration

- [ ] Inventory configurable values and build validated forms for server settings, Java and Minecraft versions, scheduling and retention, Discord scope, Playit, telemetry, and dashboard preferences. Indicate which changes need a restart.
- [ ] Keep deployment credentials and bootstrap settings in deployment configuration. Expose connection status and rotation guidance without displaying stored secrets.
- [ ] Define a versioned API contract, typed responses, stable errors, and authorization per action. Add audit records for mutations and keep raw console access outside the read API.
- [ ] Close the audit’s runtime gaps in backup consistency, restart recovery, clean shutdown, simulation isolation, Discord permissions, account-verification wiring, and Playit address handling. Test each through its normal application entry point.
- [ ] Test safe setup, backup creation, restoration into a disposable world, restart after maintenance, and recovery after partial failure.

**Implemented** · The settings form validates schedules, retention, Java heap, address override, and optional scoreboard names. Manual and scheduled backups share a save-pause and flush path. A normal stop waits for Minecraft to exit without force-killing it. Playit lookup uses the agent run-data response. More settings, permission wiring, restore testing, and operational hardening remain.

## M3 · Move application data to SQLite

- [ ] Choose a TypeScript-compatible SQLite interface for the supported Node and deployment images, including ARM64 if needed. Define database location, file permissions, migrations, backup, recovery, and retention.
- [ ] Use transactional, versioned migrations for bot-owned settings, links, event and telemetry history, and indexes. Leave Minecraft world files and native stats as the source for game data.
- [ ] Import existing JSON without losing settings, Discord snowflake precision, or links. Make retries safe and preserve the original files for rollback.
- [ ] Test fresh installs, upgraded installs, migration retries, concurrent writers, and database backup restoration.

**Implemented** · Production settings and account links use SQLite. The import is transactional and preserves the original JSON and full-precision Discord IDs. Tests cover first import, restart, duplicate link ownership, and retry after malformed JSON. Telemetry history and database restoration drills remain.

## M4 · Add project-specific telemetry and the read API

- [ ] Define the first collected metrics, their source and units, sample frequency, retention, privacy, and performance budget.
- [ ] Build and version the `mc_bot` datapack for supported Java releases. Write selected metrics to Minecraft scoreboards or command storage. Have the TypeScript collector read those values and native stats through controlled local interfaces.
- [ ] Use a consistent snapshot or event contract with source timestamps. Show last successful collection and distinguish stale, unavailable, and zero values.
- [ ] Expose documented, scoped read endpoints for server and player stats with schema examples and access tests. Use an optional companion integration only if approved and required.
- [ ] Test datapack installation and upgrades on real Java server fixtures. Measure collection overhead and verify restart, reload, duplicate event, and offline behavior. [Minecraft Java datapack format](https://minecraft.wiki/w/Data_pack)

**Implemented** · The generated datapack and TypeScript collector provide live scoreboard counters. The two versioned read routes require either the operator key or their own scoped key. A disposable Vanilla 1.21.1 server passed the datapack and RCON smoke test. Existing sources that expose matching objectives can be configured in Settings. Paper and Fabric companion builds, retention, and broader Minecraft-version validation remain. The companion sources will have separate repositories. The Fabric resolver selects stable compatible loader metadata and the stable installer dynamically.

## M5 · Make the discovered-chunk map

- [ ] Start with an MCA Selector-inspired, dimension-aware grid of chunks present in saved Anvil region files. Show coordinates, zoom, filter by dimension, and refresh after region changes.
- [ ] Separate **generated/saved** from **visited**. Track visited chunks only when telemetry can show a player actually entered them. Indicate when unsaved in-memory chunks may be missing.
- [ ] Index existing regions incrementally with bounded I/O and memory. Test negative coordinates, custom level names, separate dimension directories, large worlds, and partial writes during saves.
- [ ] Add cached terrain tiles only after the discovery layer is accurate and performs acceptably. Check whether terrain rendering is needed for the v4 release.
- [ ] Keep world and player positions behind owner authentication.

**Implemented** · The first grid displays the 32×32 occupancy table for one region at a time, refreshes the selected region, and handles negative coordinates and separate Paper dimension layouts. It reads legacy and namespaced Minecraft 26.x save layouts, with terrain rendering, measured visits, custom dimensions, and third-party map integrations still pending.

## M6 · Add player stats and NBT inspection

- [ ] Resolve profiles by UUID and show saved player metadata, inventory, armor, offhand, Ender Chest, and vanilla stats where available. Clearly label source and snapshot time.
- [ ] Read compressed NBT and version-specific item formats from bounded fixtures. Preserve NBT types in the inspector and handle missing or corrupt files cleanly.
- [ ] Verify the API and dashboard expose player and item data through read-only operations.
- [ ] Keep all NBT and inventory fields owner-only except an explicitly approved subset of read API metrics.

**Implemented** · Read-only player stats, saved inventory, armor, offhand, Ender Chest, and typed item metadata. Tests exercise compressed legacy and modern item formats, including the modern equipment compound, and verify the source file stays byte-for-byte identical.

## M7 · Rewrite the docs and archive the Python era

- [x] Audit Markdown for Python setup, commands, troubleshooting, and historical details. Move legacy documents under `docs/archive/python/` with an archive index. Keep Python source available through Git history.
- [x] Confirm the working tree has zero project `.py` files and no Python runtime dependency, installer invocation, test job, or active setup instruction.
- [ ] Write and validate the new README, installation and upgrade guide, operator manual, dashboard and Discord reference, API reference, telemetry and map guide, backup and recovery guide, troubleshooting, and contributor guide.
- [ ] Test documentation commands on a new install and on the documented upgrade path. Ensure the user can find the legacy history from the archive index.

## M8 · CI, pull request, and maintainer acceptance

- [x] Create `v4` from the existing rewrite with its working changes. Fetched `origin/main` and verified it is an ancestor.
- [x] Review remote drift and push the verified foundation to `origin/v4` for draft review.
- [ ] Set up CI for a clean install, TypeScript build and type checks, unit and integration tests, deployment validation, browser smoke tests, and a disposable real-Minecraft test. Include security and migration fixtures and report failures explicitly.
- [ ] Record the tested environment for vanilla and any optional server platform. Exercise a low-resource or ARM64 deployment where it is in scope. Use test secrets and disposable worlds.
- [x] Open a draft PR from `v4` into `main` with local test evidence, rollback steps, known limits, and this checklist.
- [ ] Mark the draft ready for review once the remaining v4 release checks are recorded.
- [ ] Maintainer manually verifies fresh install, upgrade, dashboard/Discord control, credentials, settings, backups and restoration, telemetry API, map, and player data in their environment.
- [ ] Maintainer approves and merges. Publish the release from a tested version tag only after acceptance.

## Verification log

| Status | Evidence |
| --- | --- |
| Baseline recorded | Previous local run reported a successful build, 75 TypeScript tests, and Compose validation. This is prior evidence and does not verify the v4 PR. |
| Branch ready locally | `v4` created from the rewrite. Fetched the original `slogiker/mc-bot` main branch at `6f935e1`. |
| Node 24 verification | The TypeScript build and 84 unit and integration tests passed on Node 24.23.0. |
| Browser smoke | Headless Chrome unlocked the dashboard, started simulated Minecraft, drew an Anvil chunk, inspected player stats and inventory, saved settings, and locked the dashboard. |
| Disposable Minecraft smoke | Mojang Vanilla 1.21.1 JAR, Java 25 locally, and a loopback-only server. Verified datapack loading, a tracked objective through RCON, and saved chunk occupancy. CI is configured to repeat this with Java 21. |
| Latest Fabric smoke | Minecraft 26.4 on Java 25 ran Fabric Loader 0.20.1. The bundled datapack, RCON scores, and modern saved-region map passed in a disposable world. |
| Hosted CI | The build, Node tests, Vanilla 1.21.1 on Java 21, and Fabric 26.4 on Java 25 passed in [GitHub Actions](https://github.com/slogiker/mc-bot/actions/runs/48401775912). |
| Draft PR opened | [slogiker/mc-bot#4](https://github.com/slogiker/mc-bot/pull/4) is open. Production deployment, the maintainer acceptance checklist, optional companions, and the release tag remain pending. |
