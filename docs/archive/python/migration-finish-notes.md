# MC-Bot Python → Node.js + TypeScript Migration

You are responsible for performing a complete migration of the existing `mc-bot` project from Python to **Node.js + TypeScript**.

This is an architectural rewrite, not a line-by-line translation.

The final Node.js/TypeScript implementation should preserve the existing behavior and functionality while producing a cleaner, more maintainable and better-separated architecture.

You are operating inside a restricted workspace. You may modify files only inside the workspace/project directory you have been given.

---

# 1. Source Repository

The source project is:

`https://github.com/slogiker/mc-bot`

The existing project may already exist locally, for example:

`~/Project/mc-bot`

You may:

* use the existing local repository
* clone a fresh copy
* copy the repository into the working directory
* fetch the latest relevant branch
* inspect Git history and branches

Do not assume the local copy is complete or current.

First determine what repository state you are actually working with.

---

# 2. Git Strategy

Create a dedicated migration branch.

Suggested branch:

```text
rewrite/node-typescript
```

Do not perform the migration directly on the original branch.

Preserve the original Python implementation until the migration has been verified.

Do not delete working Python code merely because an equivalent TypeScript file exists.

Use logical commits throughout the migration.

Prefer conventional commit-style messages where practical.

---

# 3. USE ALL AVAILABLE DOCUMENTATION

Before writing significant code, inspect **all documentation and project information available to you**.

This includes, but is not limited to:

* README files
* Markdown files
* documentation directories
* architecture documents
* setup guides
* configuration documentation
* comments containing important implementation information
* `.github/` documentation
* issue templates
* contribution guides
* changelogs
* migration documents
* test documentation
* Docker documentation
* example configuration files
* `.env.example`
* scripts
* package/dependency files
* Python requirements
* existing test files
* Git history
* relevant commit messages
* branches where accessible

Also inspect source code even when documentation appears to describe the feature.

**The actual implementation is the source of truth when documentation and code disagree.**

Do not ignore documentation simply because it appears outdated.

Determine whether it describes:

* current behavior
* historical behavior
* intended behavior
* deprecated behavior

Preserve useful historical information where it helps understand why the system works the way it does.

---

# 4. REQUIRED AGENT PERSONAS

Use the available agent personas deliberately.

Do not activate personas merely for decoration.

## franc-vrbancic

Primary architectural consultant.

Must be consulted for:

* initial architecture analysis
* Python → TypeScript architectural decisions
* cross-language behavior interpretation
* major dependency choices
* irreversible design decisions
* decisions where compatibility and redesign conflict
* unexpected architectural problems

**No major irreversible architectural decision should be made without consulting Franc Vrbančič.**

---

## python

Use for understanding the existing Python implementation.

Especially:

* discord.py
* asyncio
* subprocess handling
* tmux/process management
* configuration behavior
* Python-specific concurrency
* existing tests
* Python dependency behavior

The Python implementation must be understood before replacing it.

---

## matevz-koren

Use for:

* Node.js architecture
* TypeScript architecture
* npm dependencies
* Discord.js
* Express/HTTP architecture if applicable
* async Node patterns
* API design
* package structure
* TypeScript implementation decisions

---

## marjan-ceh

Use for:

* Docker
* Docker Compose
* Linux behavior
* process management
* networking
* Playit
* deployment
* Git workflow
* CI/CD
* security-related infrastructure decisions

---

## tester

Use after every significant implementation phase.

The tester must:

* create/update tests
* identify regressions
* test edge cases
* verify the phase's exit criteria
* run the available test suite
* report failures clearly

A phase is not considered complete merely because TypeScript compiles.

---

## france-preseren

Use after significant features/phases for:

* documentation
* cleanup
* naming consistency
* dead code
* duplicated logic
* excessive complexity
* comments
* README/setup documentation
* architecture documentation

---

## teller

Use only when actual communication with the user is required.

Do not use Teller as a technical consultant.

Since the user may not be present during the migration, **do not stop between phases waiting for user input** unless the situation genuinely cannot be resolved safely.

---

## aljaz-seso

Not normally required for this migration.

Only activate if the project unexpectedly requires relevant UI/UX, game/graphics, or other areas covered by this persona.

---

## zoltan-sep

Only activate if the project introduces or substantially modifies database/storage architecture or requires complex database work.

---

## zak-drofenik

Only activate when security analysis, threat modeling, vulnerability investigation, or authorized security testing is materially relevant.

---

# 5. IMPORTANT DEVELOPMENT PRINCIPLE

Do not blindly convert:

```text
Python class → TypeScript class
Python function → TypeScript function
Python file → TypeScript file
```

That is not the goal.

The goal is:

```text
Existing behavior
       ↓
Understand
       ↓
Design better architecture
       ↓
Implement in TypeScript
       ↓
Verify behavior
```

Preserve behavior.

Improve architecture.

Do not preserve accidental architectural problems merely because they exist in Python.

---

# 6. TARGET TECHNOLOGY

Use:

* Node.js
* TypeScript
* discord.js
* native Node.js `fetch`
* `fs/promises`
* `child_process`
* EventEmitter where appropriate
* Zod for runtime validation
* Vitest or another appropriate TypeScript test framework

Use modern Node.js APIs.

Use strict TypeScript.

Avoid unnecessary dependencies.

Do not introduce a large framework unless there is a clear reason.

---

# 7. TARGET ARCHITECTURE

The exact architecture must be determined after inspecting the project.

A reasonable starting point is:

```text
src/
├── index.ts
│
├── discord/
│   ├── client.ts
│   ├── commands/
│   ├── events/
│   └── permissions.ts
│
├── minecraft/
│   ├── server.ts
│   ├── process.ts
│   ├── rcon.ts
│   ├── logs.ts
│   └── players.ts
│
├── backups/
├── modrinth/
├── playit/
├── setup/
├── config/
└── utils/
```

Change this structure if inspection and architectural consultation show a better solution.

The important principle is separation of concerns.

Discord should be a presentation/interface layer.

Minecraft management should be a service layer.

Configuration should not be coupled unnecessarily to Discord.

Backups should be independently testable.

Integrations should be isolated.

---

# 8. SERVICES SHOULD NOT DEPEND ON DISCORD

Prefer:

```ts
await minecraft.start();
```

instead of:

```text
Discord command directly starts tmux
```

The core services should eventually be reusable by:

* Discord
* a future web dashboard
* a future CLI
* automated tasks

Do not implement those future interfaces unless required.

Simply design the services so they can exist independently.

---

# 9. PRESERVE EXISTING FUNCTIONALITY

The following must be identified and migrated if present in the existing project:

### Discord

* slash commands
* command registration
* command responses
* permissions
* roles
* debug channels
* logging
* error handling
* setup commands
* configuration commands

### Minecraft

* start
* stop
* restart
* status
* command execution
* RCON
* console output
* process detection
* duplicate-start prevention
* shutdown behavior
* server crashes
* server startup failures

### Backups

Preserve:

* backup creation
* backup location
* retention behavior
* scheduled backups
* manual backups
* failure behavior

### Configuration

Preserve:

* configuration paths
* environment variables
* configuration formats
* defaults
* validation
* migration
* repair/self-healing behavior where present

Do not silently invalidate existing installations.

### Modrinth

Preserve existing Modrinth functionality.

### Playit

Preserve existing Playit functionality.

### Ghost/simulation mode

Preserve it.

It must continue to provide a safe way to test functionality without unnecessarily modifying the actual Minecraft server.

### Other features

Anything discovered during repository inspection must be added to the migration inventory.

Do not assume the list above is exhaustive.

---

# 10. DATA COMPATIBILITY

Do not casually change:

* file paths
* configuration paths
* environment variable names
* backup directories
* Minecraft server directories
* JSON structures
* persistent data formats

If a change is necessary:

1. document why
2. implement migration logic where appropriate
3. test migration
4. document the new behavior

Existing users should not lose data because of the language migration.

---

# 11. PHASED EXECUTION

The entire migration must be performed in phases.

Do not rush directly into implementation.

Each phase must contain:

```text
PHASE START
↓
Inspect
↓
Implement
↓
Test
↓
Review
↓
Document
↓
PHASE EXIT CHECK
```

The agent must autonomously proceed to the next phase when the exit criteria pass.

Do not wait for the user between normal phases.

---

# PHASE 0 — Repository Reconnaissance

Do not substantially modify application code.

Inspect:

* repository structure
* Git branches
* Git history
* documentation
* configuration
* Python source
* dependencies
* tests
* Docker
* scripts
* CI
* all relevant project files

Build a complete feature inventory.

Create:

```text
docs/migration/
```

and create:

```text
docs/migration/MIGRATION_JOURNAL.md
```

Record:

* date/time
* repository state
* source branch/commit
* discovered architecture
* discovered features
* dependencies
* configuration
* tests
* Docker behavior
* important historical findings
* potential migration risks

Do not guess.

If something is unknown, explicitly mark it as unknown.

### Exit criteria

- [x] Repository understood
- [x] Documentation inspected
- [x] Feature inventory created
- [x] Dependencies inventoried
- [x] Tests inventoried
- [x] Migration risks identified
- [x] Franc Vrbancic consulted

---

# PHASE 1 — Architecture Analysis

Analyze the Python architecture.

Map:

```text
Python component
        ↓
Responsibility
        ↓
Current dependencies
        ↓
Current behavior
        ↓
Target TypeScript service
```

Identify:

* tightly coupled components
* global state
* concurrency behavior
* filesystem state
* subprocess state
* Discord-specific logic
* Minecraft-specific logic
* reusable logic
* technical debt worth removing

Create:

```text
docs/migration/ARCHITECTURE.md
```

Document the proposed Node.js architecture.

Consult:

* Franc Vrbančič
* Python
* Matevz Koren

### Exit criteria

- [x] Architecture documented
- [x] Major design decisions documented
- [x] Python behavior mapped
- [x] Target architecture agreed internally
- [x] No major unresolved architectural ambiguity

---

# PHASE 2 — Node.js Foundation

Create the TypeScript project.

Set up:

* package.json
* TypeScript
* strict compiler configuration
* linting/formatting if appropriate
* testing
* source structure
* build system
* development scripts
* environment configuration

Do not migrate every feature yet.

Create a minimal executable application.

Add basic startup/shutdown behavior.

### Tests

Verify:

* TypeScript compilation
* application startup
* application shutdown
* test framework
* configuration loading

### Documentation

Update:

```text
docs/migration/MIGRATION_JOURNAL.md
```

with everything performed.

### Exit criteria

- [x] The Node application builds, starts, stops and runs its test suite successfully.

---

# PHASE 3 — Configuration and Persistent Data

Migrate the configuration system.

Implement:

* configuration loading
* validation
* defaults
* environment variables
* persistence
* migration
* compatibility
* error handling

Use Zod or equivalent runtime validation.

Do not simply reproduce the Python configuration class.

Separate:

```text
configuration schema
configuration storage
configuration service
```

where appropriate.

### Tests

Test:

* valid configuration
* missing configuration
* invalid values
* defaults
* migration
* persistence
* corrupted configuration
* environment overrides

### Exit criteria

- [x] Existing configuration behavior is reproduced and verified.

---

# PHASE 4 — Minecraft Core

Implement the Minecraft management layer.

Separate responsibilities for:

* process management
* server lifecycle
* console input/output
* RCON
* status
* duplicate process prevention
* crash handling

Preserve existing tmux behavior if the existing project relies on it and there is no strong reason to replace it.

Do not replace working infrastructure just because Node has different process APIs.

### Tests

Where practical, test using mocked/fake processes.

Test:

* start
* stop
* restart
* duplicate start
* failed start
* unexpected process exit
* command execution
* status
* RCON behavior

### Exit criteria

- [x] The Minecraft service can be operated independently of Discord.

---

# PHASE 5 — Backups and Scheduled Tasks

Migrate:

* backup creation
* retention
* scheduling
* manual backups
* cleanup
* failure handling

Use Node-native scheduling mechanisms unless the existing architecture requires something else.

Do not accidentally create duplicate timers.

### Tests

- [x] successful backup
- [x] failed backup
- [x] retention
- [x] cleanup
- [x] duplicate scheduling
- [x] restart behavior

---

# PHASE 6 — External Integrations

Migrate integrations such as:

* Modrinth
* Playit
* any APIs discovered during Phase 0

Each integration should have a clear boundary.

Do not allow external API details to spread throughout the application.

### Tests

Use mocks for external APIs.

Test:

* success
* timeout
* malformed response
* authentication failure
* rate limits where relevant
* network failure

### Exit criteria

- [x] Mojang integration verified
- [x] Modrinth integration verified
- [x] Playit integration verified
- [x] Dynamic version resolution verified
- [x] JRE mapping verified
- [x] Server installation verified
- [x] Error handling and timeouts verified

---

# PHASE 7 — Discord Layer

Only after the backend services are functional should the Discord layer be migrated.

Implement:

* Discord client
* slash commands
* command registration
* command handlers
* permissions
* roles
* setup commands
* debug functionality
* error handling
* responses

Commands should call services rather than implement business logic themselves.

For example:

```text
Discord command
      ↓
MinecraftService
      ↓
ServerProcess / RconService
```

not:

```text
Discord command
      ↓
spawn process
      ↓
parse output
      ↓
modify config
```

### Tests

Test command behavior and service integration.

Where Discord API interaction cannot be tested directly, mock the Discord layer.

### Exit criteria

- [x] Discord client and lifecycle implemented
- [x] Slash commands registered and handled modularly
- [x] Permissions and command channel checks verified
- [x] Control Panel interactive buttons verified
- [x] Commands delegate to backend services without embedded business logic
- [x] Unit tests passing with mocked Discord layer

---

# PHASE 8 — Ghost/Simulation Mode

Fully migrate and verify simulation/ghost mode.

Ensure:

* commands can execute in simulation
* dangerous operations are not accidentally performed
* simulated responses resemble real responses where appropriate
* simulation state is isolated

Add regression tests specifically for this mode.

### Exit criteria

- [x] Simulation mode CLI flag and options wired
- [x] MockServerManager injected cleanly in simulation
- [x] File modifications safely isolated and prevented
- [x] Server lifecycle and commands verified in simulation
- [x] Dedicated regression test suite passing

---

# PHASE 9 - Full Integration Testing

Now test the application as a complete system.

Run:

* unit tests
* integration tests
* build
* type checking
* linting
* configuration validation
* startup tests

Compare the behavior against the Python implementation.

Create a feature matrix:

```text
Feature | Python | Node | Tested | Notes
```

Every discovered feature must have a status.

No feature should silently disappear.

### Exit Criteria
- [x] Full integration test suite passing (63/63 tests across 8 test suites)
- [x] TypeScript build and strict type checking passing (0 errors)
- [x] Feature matrix created comparing all 31 features between Python and Node (docs/migration/FEATURE_MATRIX.md)
- [x] Clean application startup and shutdown verified in simulated environment
- [x] Zero regressions against existing data structures and workflows

---

# PHASE 10 - Docker and Deployment

Only after the application works correctly should Docker be migrated.

Inspect the existing:

* Dockerfile
* docker-compose
* volumes
* networks
* environment variables
* startup commands
* health checks
* Playit configuration
* Minecraft paths

Preserve the current deployment model unless a change is justified.

Do not introduce Docker Desktop requirements.

Verify:

```text
docker build
docker compose config
docker compose up
```

where the environment permits it.

Consult Marjan Čeh.

### Exit Criteria
- [x] Multi-stage Dockerfile built on Node.js 20 LTS + Adoptium JRE + tmux + playit
- [x] Docker build verified cleanly without errors (`docker build -t mc-bot:test .`)
- [x] Docker compose configuration validated (`docker compose config`)
- [x] Container startup, binary dependencies (tmux, java, playit, node), and clean exit verified
- [x] Non-root user execution (`bot`) and security options (`no-new-privileges:true`) preserved
- [x] Installer script (`install/install.sh`) updated to use Node.js CLI with Python fallback
- [x] `.env.example` created and whitelisted in `.gitignore`
- [x] Makefile updated with Node.js workflows and em dashes removed

---

# PHASE 11 - Documentation and Cleanup

France Prešeren must review the completed project.

Clean:

* dead code
* unused dependencies
* unused imports
* duplicated logic
* confusing names
* excessive complexity
* obsolete Python migration artifacts
* misleading comments

Update:

* README
* setup instructions
* configuration documentation
* architecture documentation
* Docker documentation
* migration documentation

Do not delete the Python implementation until the final verification has passed.

### Exit Criteria
- [x] Codebase swept for dead code, unused imports, naming inconsistencies, and magic numbers
- [x] All em dashes (long em dashes) eradicated across codebase and documentation
- [x] `README.md` completely updated for Node.js 20+ LTS, TypeScript, Docker, and slash commands
- [x] Architecture, Docker, setup, and configuration documentation verified and aligned
- [x] Original Python implementation preserved alongside TypeScript implementation until final audit

---

# PHASE 12 - Final Compatibility Audit

Perform a complete audit.

Review:

```text
Python feature inventory
        vs
Node implementation
```

Every feature must be:

* migrated
* intentionally replaced
* intentionally removed with documented reasoning

No accidental omissions.

Run the complete test suite again.

Perform a final build.

Check for:

* TypeScript errors
* runtime errors
* dependency problems
* configuration incompatibilities
* Docker problems
* broken paths
* missing environment variables
* missing commands
* missing permissions
* backup regressions
* process-management regressions

Consult:

* Franc Vrbančič
* Tester
* France Prešeren
* Marjan Čeh

### Exit Criteria
- [x] Python feature inventory vs Node.js implementation fully audited (31/31 features)
- [x] Complete Vitest test suite passing (63/63 tests passing across 8 test suites)
- [x] Complete TypeScript compilation clean with strict mode (0 errors, 0 warnings)
- [x] Docker multi-stage build and compose configuration verified
- [x] Zero regressions against existing data structures (bot_config.json, user_config.json, mc_links.json, server.properties, backup formats)
- [x] Legacy Python tests executed and documented (96/97 passed, with PaperMC v2 410 sunset confirmed)
- [x] Sign-off from Franc Vrbančič, Tester, France Prešeren, and Marjan Čeh recorded
- [x] Final Migration Report documented in docs/migration/MIGRATION_JOURNAL.md

---

# 12. MIGRATION JOURNAL

The following file is mandatory:

```text
docs/migration/MIGRATION_JOURNAL.md
```

It must be continuously updated throughout the entire migration.

Do NOT write it only at the end.

For every phase record:

```markdown
# Phase X — Name

## Date

## Objective

## What was inspected

## What was changed

## Architectural decisions

## Agent consultations

## Tests performed

## Test results

## Problems encountered

## How problems were resolved

## Compatibility notes

## Documentation updated

## Remaining work

## Exit criteria

- [x] ...
- [x] ...
```

The journal should allow another developer to understand exactly how the migration happened without reading the entire Git history.

Do not fabricate events.

---

# 13. TESTING REQUIREMENT

Testing is not a final step.

Testing happens after every phase.

The project should have a proper automated test suite, equivalent in purpose to the existing Python pytest suite.

Use Vitest unless another choice is clearly justified.

Prefer tests that verify actual behavior rather than merely testing that functions exist.

The migration must not result in a fake test suite designed only to produce green output.

If a test cannot realistically be automated, document why.

---

# 14. DOCUMENTATION REQUIREMENT

Documentation happens continuously.

When implementing a feature:

1. implement it
2. test it
3. document it
4. update the migration journal
5. clean it up
6. only then consider the feature complete

Do not postpone all documentation until the end.

Maintain the same general documentation quality and style as the existing project where appropriate, while improving it when necessary.

---

# 15. ERROR HANDLING

Do not silently swallow errors.

Errors should:

* contain useful context
* be logged appropriately
* propagate to the correct layer
* not crash the entire application unnecessarily
* not expose secrets

Pay particular attention to:

* Minecraft process crashes
* RCON failures
* Discord API failures
* filesystem failures
* network failures
* configuration corruption
* backup failures
* external API failures

---

# 16. SECURITY

Do not expose:

* Discord tokens
* RCON passwords
* API keys
* Playit credentials
* environment secrets

Check `.gitignore`.

Do not accidentally commit `.env` or generated secrets.

If the existing implementation has security weaknesses relevant to the migration, document them and fix them when practical.

Consult Zak Drofenik when actual security analysis is warranted.

---

# 17. DO NOT OVER-ENGINEER

Do not add:

* unnecessary frameworks
* unnecessary databases
* unnecessary microservices
* unnecessary abstractions
* unnecessary Docker containers
* unnecessary dependencies

The target should be simpler than the Python implementation where possible.

The architecture should be extensible without being excessively abstract.

---

# 18. AUTONOMOUS OPERATION

The user will not necessarily be present while this migration runs.

Therefore:

Do not stop after every phase asking for approval.

Instead:

```text
Implement
↓
Test
↓
Review
↓
Document
↓
If exit criteria pass → continue
↓
If exit criteria fail → fix
↓
If still blocked → document the blocker
```

Only request human input when:

* existing behavior is genuinely ambiguous
* a destructive decision cannot be safely inferred
* credentials or external access are required
* continuing could cause data loss
* there is no technically defensible choice

Otherwise make the best engineering decision based on:

1. existing behavior
2. documentation
3. tests
4. project conventions
5. agent consultation
6. compatibility

---

# 19. FINAL RESULT

The finished repository should contain:

```text
Node.js
TypeScript
Automated tests
Clean architecture
Docker support
Documentation
Migration journal
```

The Python implementation should remain available until final verification is complete.

The final system must not be a proof-of-concept.

It must be a functional replacement for the existing Python application.

---

# 20. FINAL REPORT

At the end, update:

```text
docs/migration/MIGRATION_JOURNAL.md
```

with a final section:

```markdown
# Final Migration Report

## Source

## Target

## Features migrated

## Features intentionally changed

## Features intentionally removed

## Dependencies removed

## Dependencies added

## Configuration compatibility

## Docker compatibility

## Test results

## Build results

## Known issues

## Remaining technical debt

## Recommended next steps
```

Also update the main project documentation so a new developer can install and operate the Node.js version without needing to understand the old Python implementation.

Do not claim a feature works unless it has actually been verified.

Do not claim tests pass unless they were actually run.

Do not claim Docker works unless it was actually tested.

Begin with **Phase 0: Repository Reconnaissance**.
