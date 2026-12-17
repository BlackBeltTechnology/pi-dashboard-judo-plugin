# Proposal: add-judo-plugin-v1

## Why

JNG-6380 (template PR #174, merged to develop as `01a340e`, first develop release `20261103_151217`) stopped the JUDO template from generating any agent tooling. New JUDO projects get only a minimal `AGENTS.md`, and older projects (GhibliPOC, compsych-letter-*) still carry Claude Code tooling that pi does not use. Nothing gives a JUDO project a working pi / pi-dashboard agent setup today. The plugin must exist before older projects upgrade the template, because `generate-root` then removes their legacy tooling with nothing to replace it (see `docs/planning-brief.md`).

## What Changes

- New npm package `@blackbelt-technology/pi-dashboard-judo-plugin` (MIT, plain npm semver, published to npmjs). One package carries the `pi` field (extension, skills), a root `agents/` folder (subagent definitions) and the `pi-dashboard-plugin` field (a `judo` project type, no UI). It is installed at user scope; its guard and commands are inactive outside JUDO application projects, and its skills and subagents describe themselves as JUDO-only.
- `/judo-init`: one idempotent command for fresh, pre-JNG-6380 and already adopted JUDO projects. It lays the JUDO overlay: `.pi/settings.json` `worktreeInit`, the JUDO-owned keys of an existing `.pi/openspec-pipeline.json`, the judo-blueprint source in `.pi/dashboard/knowledge_base.json`. It records what it wrote in `.pi/judo/overlay.lock.json` and never overwrites a project edit without asking. Whenever legacy Claude Code files are present it lists them (generator-made and hand-written separately) and deletes each group only after the user confirms.
- `/judo-doctor`: read-only health report: plugin vs template / judo-cli compatibility, overlay drift against the lock, missing judo-cli jar, KB wiring, remaining legacy files.
- Command guard: in JUDO projects it blocks agent tool calls that bypass the project toolchain (bare `mvn`, pointing to `./mvnw` or `mvnd`; bare `npm`, `npx`, `pnpm` when `pnpmw` exists), read or write `model/*.model` content directly, or run destructive `judo.sh` operations without consent. It allows `./judo.sh`, `./mvnw`, `mvnd`, `./pnpmw` and `java -jar target/judo-cli.jar`.
- First pi-native JUDO content, written from scratch (no port of the legacy Claude Code agents): skills `judo-model`, `judo-backend`, `judo-frontend`; subagents `judo-modeler` and `judo-verifier`.
- Repository plumbing: LICENSE (MIT), build / typecheck / vitest, CI and an npm release workflow.

## Capabilities

### New Capabilities
- `plugin-distribution`: package manifests, install scope, JUDO project-type activation, versioning and publishing.
- `project-overlay`: which project files the plugin owns, how JUDO-owned keys are merged into project files, and the overlay lock that tracks them.
- `judo-init`: adopting a JUDO project (fresh, pre-JNG-6380, already adopted), including the confirmed removal of legacy Claude Code files.
- `judo-doctor`: the read-only health and drift report.
- `command-guard`: which agent commands are blocked, allowed or need consent in a JUDO project.
- `judo-agent-content`: the shipped JUDO skills and subagents and the rules they follow.

### Modified Capabilities
- none (first change in this repository)

## Impact

- New code in this repository only. No change to the JUDO template, judo-cli or pi-dashboard.
- Writes into JUDO projects only through `/judo-init`, after confirmation: `.pi/settings.json`, `.pi/openspec-pipeline.json`, `.pi/dashboard/knowledge_base.json`, `.pi/judo/overlay.lock.json`; deletes legacy `.claude/**`, `agent-docs/`, `judospec/`, `CLAUDE.md` only after a separate confirmation. These files are usually gitignored, so deletion cannot be undone from git.
- Depends on: pi package loading (`pi.extensions`, `skills`, package `agents/` discovery at user scope), the pi-dashboard `projectTypes` manifest field, judo-cli (`target/judo-cli.jar`), judo-blueprint (git KB source).
- Users install it once per machine: `pi install npm:@blackbelt-technology/pi-dashboard-judo-plugin`.
- Docs: `README.md` (install, commands, guard rules).
