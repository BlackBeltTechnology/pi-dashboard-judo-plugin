# judo-doctor Specification

## Purpose
`/judo-doctor` gives a read-only health report of a JUDO project's agent setup, so a user or agent can see what is missing or drifted and which command fixes it.

## Requirements

### Requirement: Read-only report
`/judo-doctor` SHALL never create, change or delete a file. It SHALL report each check as `ok`, `warn`, `fail` or `skipped` with a one-line reason and, for every `warn` or `fail`, the command that fixes it. A project file it cannot parse SHALL be reported as `fail` naming the file.

#### Scenario: No writes
- **WHEN** `/judo-doctor` runs on any project
- **THEN** no file under the project changes

#### Scenario: Broken file
- **WHEN** `.pi/openspec-pipeline.json` is invalid JSON
- **THEN** the report has a `fail` naming that file

### Requirement: Adoption and drift checks
`/judo-doctor` SHALL check adoption (lock exists, else `fail`, fix `/judo-init`, and the other lock-based checks are `skipped`); lock tracking (the lock is tracked by git, else `warn`, fix commit it); and drift, derived from the overlay plan the installed plugin would make: any entry planned as create, conflict or orphan is `warn` naming file and key, fix `/judo-init`.

#### Scenario: Not adopted
- **WHEN** no lock exists
- **THEN** adoption is `fail` with fix `/judo-init`, and lock tracking, drift, overlay updates and plugin version are `skipped` with that reason

#### Scenario: Entry without a record
- **WHEN** `.pi/openspec-pipeline.json` was created after adoption, so its entries have no lock record
- **THEN** drift is `warn` naming its entries with fix `/judo-init`

#### Scenario: Drifted key
- **WHEN** `verify.test` is `managed` and was changed after adoption
- **THEN** drift is `warn` naming `.pi/openspec-pipeline.json` and `verify.test`

#### Scenario: Kept entry unchanged
- **WHEN** `verify.test` is `kept` and unchanged since it was kept
- **THEN** drift reports no warning for it

### Requirement: Update checks
`/judo-doctor` SHALL check overlay updates (a `managed` or `kept` record's overlay hash differs from the installed plugin's overlay value: `warn` "update available", fix `/judo-init`) and plugin version (installed not lower than the lock's `pluginVersion`, else `warn`, fix `pi update npm:@blackbelt-technology/pi-dashboard-judo-plugin`).

#### Scenario: Older plugin than the lock
- **WHEN** the lock says `pluginVersion: "0.3.0"` and the installed version is `0.2.0`
- **THEN** plugin version is `warn` with fix `pi update npm:@blackbelt-technology/pi-dashboard-judo-plugin`

#### Scenario: Newer overlay value
- **WHEN** a newer plugin changed the overlay value of a `managed` entry
- **THEN** overlay updates is `warn` with fix `/judo-init`

### Requirement: Compatibility checks
`/judo-doctor` SHALL compare the template build timestamp (`judo-esm-fullstack-project-template-version`) and the judo-cli build timestamp (`judo-model-cli-version`) in `judo-version.properties` with `judo.supported` of the installed package: a lower or unknown timestamp is `warn` with fix `./judo.sh update`; an equal or higher timestamp is `ok`.

#### Scenario: Old template
- **WHEN** the template version is `1.0.0.20260903_235856_3b675ffd_develop`
- **THEN** template compatibility is `warn` with fix `./judo.sh update`

#### Scenario: Unknown version
- **WHEN** `judo-model-cli-version` has no `YYYYMMDD_HHMMSS` field
- **THEN** judo-cli compatibility is `warn` with reason "unknown version"

### Requirement: Project setup checks
`/judo-doctor` SHALL check judo-cli presence (`target/judo-cli.jar` exists, else `warn`, fix the jar-only restore command defined by `judo-init`), KB wiring (the project `knowledge_base.json` has a judo-blueprint source, matched by SSH or HTTPS URL, else `fail`, fix `/judo-init`) and legacy files (none of `.claude/`, `agent-docs/`, `judospec/`, `CLAUDE.md` exists, else `warn`, fix `/judo-init`).

#### Scenario: Healthy adopted project
- **WHEN** the project was adopted and committed, nothing was edited, versions are supported, the jar exists and no legacy path exists
- **THEN** every check is `ok`

#### Scenario: HTTPS judo-blueprint source
- **WHEN** the KB source is `https://github.com/BlackBeltTechnology/judo-blueprint`
- **THEN** KB wiring is `ok`

#### Scenario: Missing judo-cli
- **WHEN** `target/judo-cli.jar` is absent
- **THEN** judo-cli is `warn` with the jar-only restore command as fix

### Requirement: Maven availability check
When the project has no `mvnw`, `/judo-doctor` SHALL check that `command -v mvnd` succeeds in a non-interactive shell, else `warn` with fix "install mvnd or add mvnw".

#### Scenario: mvnd not on PATH
- **WHEN** the project has no `mvnw` and `command -v mvnd` fails in a non-interactive shell
- **THEN** Maven availability is `warn`

#### Scenario: Legacy files remain
- **WHEN** `.claude/` exists
- **THEN** legacy is `warn` with the path and fix `/judo-init`
