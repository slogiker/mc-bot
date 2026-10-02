from pathlib import Path

content = r'''# MC-Bot Python → Node.js + TypeScript Migration

> **Migration type:** Full architectural rewrite
> **Source:** Python
> **Target:** Node.js + TypeScript
> **Repository:** https://github.com/slogiker/mc-bot
> **Migration branch:** rewrite/node-typescript

---

# 1. Mission

Perform a complete migration of the existing `mc-bot` project from Python to Node.js + TypeScript.

This is NOT a line-by-line Python-to-TypeScript conversion.

The goal is to:

1. Fully understand the existing Python implementation.
2. Preserve all existing functionality and important behavior.
3. Redesign the architecture where the existing architecture can be improved.
4. Implement the replacement using Node.js + TypeScript.
5. Automatically test every migration phase.
6. Continuously document the migration.
7. Compare the new implementation against the original Python implementation.
8. Keep the original Python implementation available until final verification.
9. Only remove obsolete Python code after the replacement has been thoroughly verified.

The final result must be a functional replacement, not a proof of concept.

---

# 2. Workspace Restrictions

You are operating inside a restricted workspace.

Modify files only inside the allowed project directory.

The repository may already exist locally, for example:

    ~/Project/mc-bot

You may:

- use the existing repository
- clone a fresh copy
- copy the repository
- fetch the latest relevant branch
- inspect Git history
- inspect other branches
- compare commits

Do not assume the local repository is complete or up to date.

First determine exactly what repository state you are working with.

---

# 3. Git Strategy

Create a dedicated migration branch:

    rewrite/node-typescript

Do not perform the migration directly on the original branch.

Preserve the original Python implementation until the Node.js implementation has passed the final compatibility audit.

Do not delete Python files simply because an equivalent TypeScript file has been created.

Use logical commits throughout the migration.

Prefer conventional commit messages.

Examples:

    chore: initialize typescript project
    feat: add minecraft process service
    feat: migrate configuration service
    feat: migrate discord commands
    test: add minecraft lifecycle tests
    docs: document node migration architecture
    refactor: separate discord and minecraft services

Before major changes, inspect:

    git status
    git branch --show-current
    git log -1

Never discard existing user changes.

Do not use destructive commands such as:

    git reset --hard
    git clean -fd
    rm -rf

unless you have established that the target consists exclusively of generated/test data and no user work can be destroyed.

---

# 4. Documentation and Repository Reconnaissance

Before making substantial code changes, inspect ALL available project documentation and relevant repository information.

This is mandatory.

Inspect, where available:

- README.md
- all Markdown files
- documentation directories
- architecture documents
- setup guides
- configuration documentation
- migration documentation
- changelogs
- source comments
- .github/
- issue templates
- contribution guides
- test documentation
- Docker documentation
- .env.example
- example configuration files
- scripts
- dependency files
- Python requirements
- existing tests
- Git history
- relevant commit messages
- branches
- deployment files
- CI/CD configuration

Also inspect the actual source code.

Documentation and implementation may disagree.

When they do:

The actual implementation is the source of truth for current behavior.

However, determine whether conflicting documentation represents:

- current behavior
- historical behavior
- intended behavior
- deprecated behavior

Do not simply discard older documentation.

Historical documentation may explain why the current architecture behaves a certain way.

---

# 5. Agent Personas

Use the available agent personas deliberately.

Do not activate personas merely for decoration.

Each persona should be used where its expertise materially contributes to the task.

## franc-vrbancic

Primary architecture consultant.

Must be consulted for:

- initial architecture analysis
- Python → TypeScript architecture
- cross-language behavior interpretation
- major dependency decisions
- major architectural decisions
- irreversible decisions
- compatibility vs redesign decisions
- unexpected architectural problems
- decisions involving multiple technical domains

No major irreversible architectural decision should be made without consulting Franc Vrbančič.

## python

Use for understanding the existing Python implementation.

Especially:

- Python architecture
- discord.py
- asyncio
- subprocess handling
- tmux
- process management
- configuration
- Python concurrency
- existing tests
- Python dependency behavior

The existing Python implementation must be understood before it is replaced.

## matevz-koren

Use for:

- Node.js architecture
- TypeScript architecture
- discord.js
- npm dependency decisions
- Node asynchronous patterns
- API architecture
- package structure
- TypeScript implementation

## marjan-ceh

Use for:

- Docker
- Docker Compose
- Linux
- process management
- networking
- Playit
- deployment
- Git
- GitHub Actions
- CI/CD
- infrastructure
- server-side architecture
- infrastructure security

## tester

Use after every significant implementation phase.

Tester must:

- create/update automated tests
- test normal behavior
- test failure behavior
- test edge cases
- identify regressions
- run the test suite
- verify phase exit criteria

A phase is not complete merely because TypeScript compiles.

## france-preseren

Use after significant features/phases for:

- documentation
- code cleanup
- dead code
- unused imports
- unused dependencies
- naming consistency
- duplicated logic
- overly complex functions
- comments
- README
- architecture documentation
- setup documentation

## teller

Use only for communication with the user.

Do not use Teller for technical work.

The user may be unavailable during the migration.

Do not stop between normal phases waiting for the user.

## aljaz-seso

Normally not required.

Activate only if the migration unexpectedly requires relevant UI/UX, game/graphics, or other expertise covered by this persona.

## zoltan-sep

Activate if the project requires:

- database architecture
- complex SQL
- database migrations
- storage redesign
- database security

Do not activate unnecessarily.

## zak-drofenik

Activate when meaningful security analysis is required, including:

- threat modeling
- vulnerability analysis
- security testing
- OWASP-related analysis
- security hardening

Do not perform unrelated security work.

---

# 6. Core Migration Principle

Do NOT blindly perform:

    Python file → TypeScript file
    Python class → TypeScript class
    Python function → TypeScript function

Instead:

    Existing behavior
          ↓
       Understand
          ↓
       Document
          ↓
        Analyze
          ↓
    Design architecture
          ↓
      Implement TS
          ↓
         Test
          ↓
   Compare with Python

Preserve behavior.

Improve architecture.

Do not preserve accidental architectural problems simply because they exist in Python.

---

# 7. Target Technology

Use:

- Node.js
- TypeScript
- discord.js
- native fetch
- fs/promises
- child_process
- EventEmitter where appropriate
- Zod for runtime validation
- Vitest unless another testing framework is clearly justified

Use modern Node.js APIs.

Use strict TypeScript.

Prefer asynchronous APIs.

Avoid unnecessary dependencies.

Do not introduce a large framework without a clear reason.

---

# 8. Target Architecture

Determine the exact architecture after inspecting the existing project.

A possible starting structure is:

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

This is only a starting point.

Change the structure if architectural analysis shows a better solution.

---

# 9. Separation of Concerns

Discord should be an interface layer.

Minecraft management should be a service layer.

Configuration should be independently testable.

Backups should be independently testable.

External integrations should be isolated.

Prefer:

    await minecraft.start();

over:

    Discord command
        ↓
    directly manipulate tmux
        ↓
    directly modify files
        ↓
    directly execute RCON

Core services should be reusable by future interfaces such as:

- Discord
- CLI
- web dashboard
- automation

Do not implement those future interfaces unless required.

Simply ensure the architecture does not prevent them.

---

# 10. Existing Functionality Must Be Preserved

During Phase 0, create a complete feature inventory.

The following are known areas that must be investigated and migrated if present.

## Discord

- slash commands
- command registration
- command responses
- permissions
- roles
- debug channels
- logging
- error handling
- setup commands
- configuration commands

## Minecraft

- start
- stop
- restart
- status
- command execution
- RCON
- console output
- process detection
- duplicate-start prevention
- shutdown behavior
- server crash handling
- server startup failures

## Backups

Preserve:

- backup creation
- backup location
- retention
- scheduled backups
- manual backups
- cleanup
- failure handling

## Configuration

Preserve:

- configuration paths
- environment variables
- configuration formats
- defaults
- validation
- migration
- repair/self-healing behavior where applicable

## Modrinth

Preserve all existing Modrinth functionality.

## Playit

Preserve all existing Playit functionality.

## Ghost / Simulation Mode

Preserve this functionality.

It must continue to provide a safe method of testing functionality without unnecessarily modifying the real Minecraft server.

## Other Features

Anything discovered during repository inspection becomes part of the migration inventory.

The above list is not exhaustive.

---

# 11. Data Compatibility

Do not casually change:

- configuration paths
- data paths
- environment variable names
- backup paths
- Minecraft server paths
- JSON structures
- persistent data formats

If a change is necessary:

1. document it
2. explain why it is necessary
3. implement migration logic if appropriate
4. test the migration
5. document the resulting behavior

Existing installations must not lose data because of the language migration.

---

# 12. Migration Journal

Create:

    docs/migration/

Create and continuously maintain:

    docs/migration/MIGRATION_JOURNAL.md

This is a living engineering document.

Do not write it only at the end.

Update it after every meaningful task and phase.

It should record what actually happened during the migration.

Do not fabricate information.

---

# 13. Feature Matrix

Create:

    docs/migration/FEATURE_MATRIX.md

Use a detailed matrix:

    | Area | Feature | Python | Node | Tests | Status | Notes |
    |---|---|---:|---:|---:|---|---|

Every discovered feature must be represented.

Use statuses such as:

- Not started
- In progress
- Implemented
- Tested
- Complete
- Blocked
- Intentionally changed
- Intentionally removed

Do not mark a feature Complete merely because the corresponding source file exists.

---

# 14. Migration Journal Format

For every phase use:

    # Phase X — Phase Name

    ## Date

    ## Objective

    ## Repository State

    ## What Was Inspected

    ## What Was Changed

    ## Architectural Decisions

    ## Why These Decisions Were Made

    ## Agent Consultations

    ## Tests Performed

    ## Test Results

    ## Problems Encountered

    ## Root Causes

    ## How Problems Were Resolved

    ## Compatibility Notes

    ## Documentation Updated

    ## Remaining Work

    ## Exit Criteria

    - [x] ...

Update the journal continuously.

Record failures as well as successes.

---

# 15. Baseline Testing

Before modifying the Python implementation, determine whether the existing project has a working test suite.

Run the existing tests where possible.

For example:

    pytest

Also identify:

    python --version
    pip --version

and dependency information.

Record the baseline result.

If existing tests fail before migration:

- do not automatically modify unrelated Python code
- record the failures
- determine whether they are environmental or actual project failures
- use them as baseline information
- distinguish pre-existing failures from migration regressions

Example:

    ## Python Baseline

    Command:
    pytest

    Result:
    X passed
    Y failed

    Pre-existing failures:
    - ...

    Environment:
    Python ...
    OS ...

---

# 16. Compatibility Classification

For every significant behavior change, classify it as:

    IDENTICAL

The Node implementation behaves the same.

    EQUIVALENT

The implementation differs internally but produces equivalent behavior.

    IMPROVED

The behavior was intentionally changed to fix a documented problem or improve reliability.

    REMOVED

The behavior was intentionally removed.

    UNKNOWN

There is insufficient evidence to determine compatibility.

Do not leave important features UNKNOWN at the end unless the limitation is explicitly documented.

---

# PHASE 0 — Repository Reconnaissance

## Goal

Understand the existing project before changing its architecture.

## Tasks

Inspect:

- repository structure
- branches
- Git history
- documentation
- source code
- dependencies
- configuration
- tests
- Docker
- scripts
- CI/CD
- deployment files
- external integrations

Create a complete feature inventory.

Create:

    docs/migration/MIGRATION_JOURNAL.md

Record:

- current branch
- current commit
- repository state
- architecture
- features
- dependencies
- configuration
- tests
- Docker behavior
- external integrations
- important historical findings
- migration risks
- unknowns

Do not guess.

If something is unknown, explicitly mark it as unknown.

Consult:

- franc-vrbancic
- python

## Exit Criteria

- [ ] Repository structure understood
- [ ] All available documentation inspected
- [ ] Feature inventory created
- [ ] Dependency inventory created
- [ ] Test inventory created
- [ ] Configuration inventory created
- [ ] Docker/deployment inventory created
- [ ] Python baseline test result recorded
- [ ] Migration risks identified
- [ ] Unknown behavior explicitly documented
- [ ] Franc Vrbančič consulted
- [ ] Python persona consulted
- [ ] Migration journal updated

Only continue when these criteria are satisfied.

---

# PHASE 1 — Architecture Analysis

## Goal

Design the target Node.js architecture before implementing the majority of the system.

Map:

    Python component
          ↓
    Responsibility
          ↓
    Current dependencies
          ↓
    Current behavior
          ↓
    Target TypeScript service

Identify:

- tightly coupled components
- global state
- concurrency behavior
- filesystem state
- subprocess state
- Discord-specific logic
- Minecraft-specific logic
- reusable logic
- technical debt worth removing
- behavior that must remain compatible
- behavior that can safely be redesigned

Create:

    docs/migration/ARCHITECTURE.md

Document:

- current architecture
- target architecture
- service boundaries
- dependency boundaries
- data flow
- process lifecycle
- error handling strategy
- configuration architecture
- testing architecture
- major design decisions
- migration risks

Consult:

- franc-vrbancic
- python
- matevz-koren

## Exit Criteria

- [ ] Existing architecture documented
- [ ] Target architecture documented
- [ ] Python behavior mapped
- [ ] Service boundaries defined
- [ ] Major dependencies selected
- [ ] Major architectural decisions documented
- [ ] Required agents consulted
- [ ] Migration journal updated

---

# PHASE 2 — Node.js Foundation

## Goal

Create the basic Node.js + TypeScript project without migrating the entire application yet.

Set up:

- package.json
- TypeScript
- strict TypeScript configuration
- build system
- test framework
- development scripts
- linting/formatting where appropriate
- source structure
- environment configuration
- startup/shutdown handling

Create a minimal executable application.

Do not migrate all features during this phase.

## Tests

Verify:

- TypeScript compilation
- application startup
- application shutdown
- test framework
- configuration bootstrap
- development command
- production build

Consult:

- matevz-koren

## Exit Criteria

- [ ] Node project builds
- [ ] TypeScript is strict
- [ ] Application starts
- [ ] Application shuts down cleanly
- [ ] Tests execute
- [ ] Development workflow works
- [ ] Production build works
- [ ] Documentation updated
- [ ] Tests pass
- [ ] Tester reviewed the phase

---

# PHASE 3 — Configuration and Persistent Data

## Goal

Migrate the configuration and persistent data system.

Implement:

- configuration loading
- configuration validation
- defaults
- environment variables
- persistence
- migration
- compatibility
- error handling
- repair/self-healing behavior where applicable

Use Zod or an equivalent runtime schema validator.

Do not simply reproduce the Python configuration class.

Prefer separation between:

    Configuration Schema
            ↓
    Configuration Storage
            ↓
    Configuration Service

where appropriate.

## Tests

Test:

- valid configuration
- missing configuration
- invalid configuration
- defaults
- environment overrides
- persistence
- migration
- corrupted configuration
- incompatible configuration
- concurrent access where relevant

## Exit Criteria

- [ ] Configuration migrated
- [ ] Existing configuration behavior preserved
- [ ] Validation implemented
- [ ] Migration implemented where required
- [ ] Tests implemented
- [ ] Tests pass
- [ ] Documentation updated
- [ ] Tester reviewed the phase
- [ ] Migration journal updated

---

# PHASE 4 — Minecraft Core

## Goal

Implement the Minecraft management layer independently from Discord.

Separate responsibilities for:

- process management
- server lifecycle
- console input
- console output
- RCON
- status
- process detection
- duplicate-start prevention
- crash handling
- shutdown handling

Preserve existing tmux behavior if the existing project depends on it and there is no strong reason to replace it.

Do not replace working infrastructure simply because Node provides different APIs.

The migration should preserve operational behavior unless an intentional architectural improvement is documented.

## Tests

Where practical, use mocked/fake processes.

Test:

- start
- stop
- restart
- duplicate start
- failed start
- unexpected process exit
- command execution
- status
- RCON behavior
- process detection
- shutdown
- crash handling

The Minecraft service must be usable without Discord.

Consult:

- franc-vrbancic
- python
- matevz-koren

## Exit Criteria

- [ ] Minecraft service exists independently
- [ ] Process management migrated
- [ ] RCON migrated
- [ ] Console handling migrated
- [ ] Duplicate-start prevention implemented
- [ ] Crash handling implemented
- [ ] Tests implemented
- [ ] Tests pass
- [ ] Documentation updated
- [ ] Agent consultations completed
- [ ] Tester reviewed the phase

---

# PHASE 5 — Backups and Scheduled Tasks

## Goal

Migrate backup functionality and scheduled operations.

Implement:

- backup creation
- backup storage
- retention
- cleanup
- scheduled backups
- manual backups
- failure handling
- duplicate scheduler prevention

Use Node-native scheduling where appropriate unless existing infrastructure requires otherwise.

Be careful not to create multiple timers after reconnects/reloads/restarts.

## Tests

Test:

- successful backup
- failed backup
- retention
- cleanup
- scheduled execution
- duplicate scheduler prevention
- restart behavior
- filesystem failures

## Exit Criteria

- [ ] Backup system migrated
- [ ] Scheduling migrated
- [ ] Retention preserved
- [ ] Failure handling implemented
- [ ] Tests implemented
- [ ] Tests pass
- [ ] Documentation updated
- [ ] Tester reviewed the phase

---

# PHASE 6 — External Integrations

## Goal

Migrate all external integrations discovered during Phase 0.

Known integrations may include:

- Modrinth
- Playit
- external APIs
- other services discovered in the repository

Each integration should have a clear boundary.

Do not allow external API implementation details to spread throughout the application.

Use service/client abstractions where they genuinely improve testability.

## Tests

Use mocks for external APIs where appropriate.

Test:

- successful requests
- failed requests
- timeout
- malformed responses
- authentication failures
- rate limits where relevant
- network failures
- unavailable services

Consult:

- matevz-koren
- marjan-ceh
- franc-vrbancic when architecture is affected

## Exit Criteria

- [ ] Every discovered integration accounted for
- [ ] Modrinth migrated if present
- [ ] Playit migrated if present
- [ ] External API boundaries established
- [ ] Tests implemented
- [ ] Tests pass
- [ ] Documentation updated
- [ ] Tester reviewed the phase

---

# PHASE 7 — Discord Layer

## Goal

Migrate the Discord interface only after the backend services are functional.

Implement:

- Discord client
- slash commands
- command registration
- command handlers
- permissions
- roles
- setup commands
- configuration commands
- debug functionality
- logging
- error handling
- responses

Commands should call services.

Commands should not contain large amounts of business logic.

Prefer:

    Discord command
          ↓
       Service
          ↓
    Minecraft / Config / Backup / Integration

instead of:

    Discord command
          ↓
    direct filesystem manipulation
          ↓
    direct process management
          ↓
    direct RCON

## Tests

Test:

- command registration where practical
- command handlers
- permission behavior
- role behavior
- error handling
- service invocation
- simulation behavior
- Discord integration boundaries

Mock Discord API behavior where necessary.

Consult:

- matevz-koren
- python
- tester

## Exit Criteria

- [ ] Discord client migrated
- [ ] All discovered commands migrated
- [ ] Permissions migrated
- [ ] Roles migrated
- [ ] Debug functionality migrated
- [ ] Error handling migrated
- [ ] Tests implemented
- [ ] Tests pass
- [ ] Documentation updated
- [ ] Tester reviewed the phase

---

# PHASE 8 — Ghost / Simulation Mode

## Goal

Fully migrate and verify Ghost/Simulation Mode.

Ensure:

- simulated commands execute safely
- real Minecraft operations are not accidentally performed
- simulated responses are appropriate
- state remains isolated
- destructive operations remain protected

Add explicit regression tests.

Test both:

    simulation mode
    real mode

Ensure the two modes cannot accidentally cross-contaminate.

## Exit Criteria

- [ ] Simulation mode migrated
- [ ] Dangerous real operations protected
- [ ] Simulation state isolated
- [ ] Regression tests added
- [ ] Tests pass
- [ ] Documentation updated
- [ ] Tester reviewed the phase

---

# PHASE 9 — Full Integration Testing

## Goal

Verify the complete Node.js application.

Run:

- unit tests
- integration tests
- type checking
- linting
- build
- startup tests
- configuration validation
- relevant process tests

Compare behavior against the Python implementation.

Ensure FEATURE_MATRIX.md contains every discovered feature.

Every feature must have a status.

No feature may silently disappear.

## Exit Criteria

- [ ] Complete feature matrix created
- [ ] All known features accounted for
- [ ] Unit tests pass
- [ ] Integration tests pass
- [ ] Type checking passes
- [ ] Build passes
- [ ] Linting passes where configured
- [ ] Compatibility differences documented
- [ ] Tester completed integration review
- [ ] Migration journal updated

---

# PHASE 10 — Docker and Deployment

## Goal

Migrate the deployment environment only after the application itself is functional.

Inspect existing:

- Dockerfile
- Docker Compose
- volumes
- networks
- environment variables
- startup commands
- health checks
- Playit configuration
- Minecraft paths
- backup paths
- persistent data

Preserve the current deployment model unless there is a documented reason to change it.

Do not introduce Docker Desktop requirements.

Verify where the environment permits:

    docker build
    docker compose config
    docker compose up

Also verify persistent volumes and paths.

Consult:

- marjan-ceh
- franc-vrbancic for major architectural changes

## Exit Criteria

- [ ] Dockerfile migrated
- [ ] Compose configuration migrated
- [ ] Environment variables preserved
- [ ] Volumes preserved
- [ ] Networks verified
- [ ] Startup behavior verified
- [ ] Playit behavior verified where possible
- [ ] Documentation updated
- [ ] Docker tests pass where environment permits
- [ ] Marjan Čeh reviewed the deployment

---

# PHASE 11 — Documentation and Code Cleanup

## Goal

Bring the migrated codebase to production-quality readability.

Activate:

- france-preseren

Review for:

- dead code
- unused dependencies
- unused imports
- duplicated logic
- confusing names
- inconsistent naming
- overly complex functions
- unnecessary abstractions
- unnecessary comments
- misleading comments
- obsolete migration artifacts
- obsolete Python references
- stale documentation

Update:

- README.md
- setup instructions
- configuration documentation
- architecture documentation
- Docker documentation
- migration documentation
- command documentation
- troubleshooting documentation

Do not delete the Python implementation yet unless final verification has already passed.

## Exit Criteria

- [ ] Code cleaned
- [ ] Documentation reviewed
- [ ] README updated
- [ ] Setup documentation updated
- [ ] Architecture documentation updated
- [ ] Docker documentation updated
- [ ] Migration journal updated
- [ ] Tests still pass
- [ ] Build still passes
- [ ] France Prešeren reviewed the project

---

# PHASE 12 — Final Compatibility Audit

## Goal

Perform the final migration verification.

Compare:

    Python feature inventory
            ↓
            vs
            ↓
    Node implementation

Every feature must be:

- migrated
- intentionally replaced
- intentionally removed with documented reasoning

There must be no accidental omissions.

Run the complete test suite again.

Perform a final build.

Check for:

- TypeScript errors
- runtime errors
- dependency problems
- configuration incompatibilities
- Docker problems
- broken paths
- missing environment variables
- missing commands
- missing permissions
- backup regressions
- process-management regressions
- RCON regressions
- Discord regressions
- Playit regressions
- Modrinth regressions
- simulation-mode regressions

Consult:

- franc-vrbancic
- tester
- france-preseren
- marjan-ceh

## Exit Criteria

- [ ] Complete compatibility audit performed
- [ ] Feature matrix complete
- [ ] No unexplained missing functionality
- [ ] Full test suite passes
- [ ] Type checking passes
- [ ] Production build passes
- [ ] Docker verified where possible
- [ ] Documentation complete
- [ ] Migration journal complete
- [ ] All known issues documented
- [ ] Final agent review completed

---

# 63. Additional Engineering Rules

## 63.1 Python as Behavioral Oracle

During the migration, keep the Python implementation available as a reference.

When behavior is unclear, inspect:

1. Python source
2. Python tests
3. configuration
4. documentation
5. Git history
6. runtime behavior if possible

Use the Python implementation to answer:

- What happens when the server is already running?
- What happens when the server is offline?
- What happens when RCON fails?
- What happens when a command is executed without permission?
- What happens when configuration is missing?
- What happens when configuration is malformed?
- What happens when a backup fails?
- What happens when an external API is unavailable?
- What happens after the Minecraft process unexpectedly exits?
- What happens after a Discord reconnect?
- What happens during application restart?

Do not silently choose a different behavior merely because the Node implementation makes it easier.

If behavior is intentionally improved, document the difference.

---

# 64. Dependency Migration

Create a dependency comparison.

Example:

    | Python | Purpose | Node.js replacement | Reason |
    |---|---|---|---|
    | discord.py | Discord API | discord.js | Native Node implementation |
    | aiohttp | HTTP | native fetch | Node runtime capability |
    | aiofiles | Async filesystem | fs/promises | Node runtime capability |
    | psutil | System/process information | native APIs / selected dependency | Based on required functionality |

Do not blindly recreate every Python dependency in npm.

For each dependency ask:

1. Is it still required?
2. Does Node already provide the functionality?
3. Is the dependency actively maintained?
4. Does it introduce unnecessary complexity?
5. Does it make testing harder?
6. Does it create security or operational concerns?

Prefer the smallest reasonable dependency set.

---

# 65. Process Management Rules

Minecraft process management is one of the highest-risk parts of the migration.

Before changing process handling, fully understand:

- how the Python bot starts Minecraft
- how it identifies the process
- how tmux is used
- how the server is stopped
- how commands are sent
- how output is read
- how crashes are detected
- how duplicate processes are prevented
- how startup is detected
- how shutdown is detected
- what happens when tmux does not exist
- what happens when Minecraft is manually started
- what happens when the process disappears unexpectedly

Do not assume:

    process exists = Minecraft is ready

if the Python implementation distinguishes process existence from server readiness.

Preserve meaningful readiness detection.

---

# 66. RCON Rules

Inspect the current Python RCON implementation carefully.

Document:

- host
- port
- authentication
- timeout
- connection lifecycle
- reconnection behavior
- command execution
- response parsing
- failure handling

Do not expose RCON credentials in logs.

Tests should use mocks or a controlled test server where possible.

---

# 67. Discord Command Migration Rules

Before migrating commands, create a command inventory.

Example:

    | Command | Permission | Arguments | Backend Service | Python Behavior | Node Status |
    |---|---|---|---|---|---|

For every command determine:

- command name
- description
- options
- required options
- permissions
- role restrictions
- response behavior
- ephemeral/public response
- errors
- backend functionality
- simulation behavior

Do not assume commands are interchangeable simply because the names are the same.

---

# 68. Configuration Migration Rules

Record every known environment variable.

Example:

    | Variable | Required | Default | Purpose | Python | Node | Compatible |
    |---|---|---|---|---|---|---|

Preserve names where practical.

If a name must change:

- support the old name where practical
- warn about deprecated names
- document the migration
- test both paths

Do not silently break existing deployments.

---

# 69. Filesystem Rules

Identify:

- Minecraft directory
- backup directory
- configuration directory
- logs
- generated files
- persistent data
- temporary files
- Docker-mounted paths

Do not hard-code paths that were previously configurable.

Use platform-safe path handling.

Do not assume the application always runs from its repository root.

---

# 70. Concurrency Rules

Python asyncio behavior must be understood before translating it to Node.

Pay particular attention to:

- simultaneous Discord commands
- simultaneous start requests
- simultaneous backup requests
- scheduled jobs overlapping manual jobs
- multiple RCON operations
- filesystem writes
- configuration writes
- application shutdown during active operations

Prevent race conditions.

For example:

    start()
    start()

must not accidentally produce two Minecraft processes.

Use explicit state management or locking where necessary.

---

# 71. Logging

Create a consistent logging strategy.

Logs should provide enough information to diagnose:

- startup
- shutdown
- Minecraft lifecycle
- RCON
- Discord
- backups
- integrations
- configuration
- errors

Avoid logging secrets.

Avoid excessive debug logging in normal production operation.

If the existing application has a recognizable logging style, preserve useful behavior while improving consistency.

---

# 72. Graceful Shutdown

The Node application must handle shutdown correctly.

Consider:

    SIGINT
    SIGTERM

During shutdown:

1. stop accepting new work
2. prevent new scheduled tasks
3. finish or safely cancel appropriate operations
4. disconnect Discord cleanly
5. stop Minecraft only if the existing application's semantics require it
6. close RCON resources
7. flush relevant logs/state
8. exit cleanly

Do not introduce automatic Minecraft shutdown behavior if the Python implementation intentionally leaves Minecraft running.

Verify the actual existing behavior first.

---

# 73. Startup and Recovery

Document application startup behavior.

Determine:

- whether Minecraft is automatically started
- whether the bot reconnects automatically
- whether configuration is repaired
- whether scheduled tasks are initialized
- whether existing Minecraft processes are detected
- whether duplicate processes are prevented
- whether integrations are initialized immediately or lazily

The Node implementation should reproduce intended recovery behavior.

---

# 74. Testing Philosophy

Tests should verify behavior, not implementation details.

Prefer:

    Given state
    When operation occurs
    Then expected observable result occurs

rather than:

    Check that function X was called exactly once

unless the call itself is the meaningful behavior.

Examples:

    Minecraft already running
    → start request
    → no second process is created

    Backup fails
    → scheduler remains operational
    → failure is logged

    Unauthorized Discord user
    → command rejected
    → Minecraft service not executed

    Simulation mode enabled
    → destructive Minecraft operation is not executed

---

# 75. Temporary Test Infrastructure

Tests must not accidentally operate on a real Minecraft server.

Use:

- temporary directories
- fake processes
- mocks
- test fixtures
- isolated configuration
- fake RCON servers
- test Discord clients/mocks

Do not let automated tests:

- delete real Minecraft worlds
- stop a real server
- overwrite production configuration
- delete real backups
- use production credentials

---

# 76. Environment Detection

If functionality depends on unavailable software such as:

- Docker
- tmux
- Minecraft
- RCON
- Discord credentials
- Playit
- network access

detect the limitation.

Do not fake successful integration tests.

Instead document:

    Integration unavailable in current environment

and explain:

- what was tested
- what could not be tested
- why
- what would be required for verification

---

# 77. No Fake Compatibility

Never claim:

    fully compatible

based only on:

    npm run build

or:

    tests passed

Compatibility requires comparing actual functionality.

A successful TypeScript build proves only that the TypeScript code compiles.

It does not prove:

- Discord behavior
- Minecraft behavior
- RCON behavior
- backup behavior
- Playit behavior
- configuration compatibility
- Docker compatibility

---

# 78. TypeScript Standards

Use strict TypeScript.

Avoid:

    any

unless there is a documented reason.

Prefer explicit types.

Use:

    unknown

when input type is genuinely unknown and validate it before use.

Do not use excessive type gymnastics.

Prefer readable types.

Keep public service APIs clear.

---

# 79. Runtime Validation

TypeScript types disappear at runtime.

External data must therefore be validated where appropriate.

Examples:

- environment variables
- JSON configuration
- Modrinth API responses
- Playit responses
- Discord command input
- RCON responses where parsing is required
- external HTTP responses

Use Zod or another justified runtime validator.

Do not blindly trust external JSON.

---

# 80. Async Error Handling

Avoid unhandled promise rejections.

Every long-running asynchronous operation should have deliberate error handling.

Pay special attention to:

    setInterval(...)
    setTimeout(...)
    EventEmitter
    child_process
    Discord event handlers
    HTTP requests
    filesystem operations

Errors from background operations must not silently disappear.

---

# 81. Event Handling

Be careful with event listeners.

Do not accidentally register the same listener multiple times.

This is particularly important for:

- Discord reconnects
- Minecraft process events
- scheduled tasks
- RCON events
- log streams

Tests should detect duplicate handlers where relevant.

---

# 82. Resource Cleanup

Any resource opened by the application should have a defined lifecycle.

Examples:

- file handles
- child processes
- sockets
- RCON connections
- timers
- event listeners
- HTTP resources

Do not create resources that remain alive unintentionally after shutdown.

---

# 83. Security

Never expose or commit:

- Discord tokens
- RCON passwords
- API keys
- Playit credentials
- environment secrets

Check:

    .gitignore

Make sure `.env` and generated credentials are not accidentally committed.

If security weaknesses are discovered during migration:

1. document them
2. fix them where practical
3. test the fix
4. consult zak-drofenik when meaningful security analysis is required

Do not perform unrelated security work.

---

# 84. Documentation Style

Keep documentation practical.

Documentation should answer:

- What is this?
- How does it work?
- How do I install it?
- How do I configure it?
- How do I run it?
- How do I use it?
- How do I troubleshoot it?
- How do I develop it?
- How do I run tests?
- How does the architecture work?

Avoid documenting implementation details that are likely to become obsolete unless they are useful to maintainers.

---

# 85. Final Cleanup Rules

After final compatibility verification:

Inspect for:

    *.py
    requirements.txt
    Python-specific Docker configuration
    Python startup scripts
    Python-only documentation
    unused Python test infrastructure

Do not automatically delete them.

For each item determine:

    Still required
    Historical reference
    Migration artifact
    Obsolete

Only remove items classified as obsolete.

Record removals in the migration journal.

---

# 86. Final Repository Requirements

The completed repository should contain, at minimum:

- Node.js
- TypeScript
- automated tests
- clean architecture
- Docker support
- documentation
- migration documentation
- migration journal
- feature compatibility matrix

The Python implementation should remain available until final verification is complete.

After the final compatibility audit, determine which Python files are truly obsolete.

Only then may obsolete Python implementation files be removed.

Any removal must be documented.

---

# 87. Final Migration Report

At the end, update:

    docs/migration/MIGRATION_JOURNAL.md

with:

    # Final Migration Report

    ## Source

    Python

    ## Target

    Node.js + TypeScript

    ## Migration Branch

    rewrite/node-typescript

    ## Features Migrated

    List all migrated features.

    ## Features Intentionally Changed

    List all behavior changes and explain why.

    ## Features Intentionally Removed

    List anything intentionally removed and explain why.

    ## Dependencies Removed

    List removed Python dependencies.

    ## Dependencies Added

    List Node.js/npm dependencies.

    ## Configuration Compatibility

    Explain compatibility with existing installations.

    ## Data Compatibility

    Explain persistent-data compatibility and migration.

    ## Docker Compatibility

    Explain Docker compatibility and any changes.

    ## Test Results

    Include actual test results.

    ## Build Results

    Include actual build/type-check results.

    ## Integration Results

    Include actual integration-test results.

    ## Known Issues

    List remaining issues.

    ## Remaining Technical Debt

    List known technical debt.

    ## Documentation

    List documentation updated.

    ## Agent Reviews

    List relevant persona reviews performed.

    ## Recommended Next Steps

    List concrete next steps.

Do not claim something works unless it has actually been verified.

Do not claim tests pass unless they were actually run.

Do not claim Docker works unless it was actually tested.

---

# 88. Final User Report

When the autonomous migration is complete, provide a concise final report containing:

- migration status
- branch
- Node.js version
- TypeScript version
- tests
- build
- integration tests
- Docker status
- features migrated
- intentional behavior changes
- known limitations
- files/docs created
- important architectural decisions

Do not provide a vague statement such as:

    Migration complete.

Provide concrete evidence.

Only report numbers/results that were actually obtained.

---

# 89. Autonomous Operation

The user may not be present during the migration.

Therefore:

DO NOT stop between normal phases asking for approval.

Use:

    Implement
        ↓
      Test
        ↓
      Review
        ↓
    Document
        ↓
    Check exit criteria
        ↓
    PASS → Continue
        ↓
    FAIL → Investigate and fix
        ↓
      Retest

If a test fails:

    Failure
      ↓
    Investigate root cause
      ↓
    Fix implementation
      ↓
    Run test again
      ↓
    Repeat until resolved

Do not mark a phase complete while known failures remain unless the failure is genuinely impossible to resolve in the current environment.

If a blocker cannot be resolved:

1. document the exact blocker
2. document what was attempted
3. document why it cannot be resolved
4. preserve the current working state
5. continue with independent work where safe

---

# 90. Human Input

Only require user input when:

- existing behavior is genuinely ambiguous
- a destructive decision cannot safely be inferred
- credentials/external access are required
- continuing could cause data loss
- no technically defensible implementation choice exists

Otherwise make the best engineering decision based on:

1. existing behavior
2. documentation
3. tests
4. repository history
5. project conventions
6. agent consultation
7. compatibility
8. simplicity

Do not ask the user about normal implementation decisions.

---

# 91. Final Success Criteria

The migration is considered complete only when:

- [ ] Node.js application builds successfully
- [ ] TypeScript type checking passes
- [ ] Automated tests pass
- [ ] Important integration tests pass
- [ ] Existing functionality has been accounted for
- [ ] Existing configuration/data compatibility has been verified
- [ ] Minecraft process management works
- [ ] RCON works
- [ ] Discord functionality works
- [ ] Permissions work
- [ ] Backups work
- [ ] Scheduled tasks work
- [ ] Modrinth integration works where applicable
- [ ] Playit integration works where applicable
- [ ] Ghost/simulation mode works
- [ ] Docker works where the environment permits testing
- [ ] Documentation is complete
- [ ] Migration journal is complete
- [ ] Feature matrix is complete
- [ ] Code has been reviewed and cleaned
- [ ] No unexplained functionality has been lost
- [ ] Final compatibility audit has been completed

---

# 92. Start

Do not immediately rewrite code.

Start with:

    PHASE 0 — Repository Reconnaissance

First inspect the repository, documentation, tests, configuration, Git history, Docker setup, and existing Python implementation.

Then consult the required agent personas.

Then create the migration inventory and migration journal.

Only proceed to implementation after Phase 0 exit criteria have been satisfied.

Work through all phases autonomously.

Do not stop after each phase.

Do not ask the user to approve ordinary implementation decisions.

Do not rush.

Do not blindly translate Python.

Understand first.

Design second.

Implement third.

Test continuously.

Document continuously.

Review continuously.

Preserve compatibility.

Improve architecture where justified.

At the end, leave the repository in a state where another developer can understand:

1. what the old Python application did
2. what the new Node.js application does
3. how the architecture changed
4. why the architecture changed
5. what behavior stayed compatible
6. what behavior intentionally changed
7. what tests prove
8. what remains unverified
9. how to run the new application
10. how to deploy it

Start now with:

    PHASE 0 — Repository Reconnaissance

Do not begin the rewrite until the repository has been fully inspected and the Phase 0 exit criteria have been satisfied.
'''

path = Path("Migration-to-node.md")
path.write_text(content, encoding="utf-8")
print(f"Created: {path.resolve()}")