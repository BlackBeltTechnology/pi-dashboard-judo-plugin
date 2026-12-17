# plugin-distribution Specification

## Purpose
How the JUDO plugin is packaged, installed, activated only in JUDO application projects, versioned and published, so one user-scope install serves every JUDO project on a machine.

## Requirements

### Requirement: One package for pi and pi-dashboard
The plugin SHALL be one npm package, `@blackbelt-technology/pi-dashboard-judo-plugin`, whose `package.json` carries a `pi` field listing its extension and skills, a `pi-dashboard-plugin` field with id `judo`, a display name, `hostApi` `^3.0.0`, an empty `claims` list and one project type, and a root `agents/` folder with its subagent definitions. The package SHALL carry no `bridge`, `client`, `clientBundle` or `server` entry.

#### Scenario: Manifests are valid
- **WHEN** the packed package is inspected
- **THEN** `pi.extensions` and `pi.skills` resolve to files inside the package, `agents/*.md` are in the tarball, and `pi-dashboard-plugin` has `id: "judo"`, `hostApi: "^3.0.0"`, `claims: []` and none of `bridge`, `client`, `clientBundle`, `server`

#### Scenario: Dashboard loads the plugin
- **WHEN** the package is installed with `pi install npm:@blackbelt-technology/pi-dashboard-judo-plugin` and the dashboard starts
- **THEN** the dashboard lists plugin `judo` as loaded with no host-api error

#### Scenario: The extension is loaded once
- **WHEN** the package is installed and the dashboard has the plugin enabled
- **THEN** exactly one instance of `/judo-init`, `/judo-doctor` and the command guard is registered in a pi session (no `/judo-init:1`, `/judo-init:2` suffixes)

### Requirement: JUDO project type
The dashboard manifest SHALL declare the project type `judo` with the marker `judo-version.properties`. The plugin SHALL treat a folder as a JUDO project root only when its `judo-version.properties` contains a `judo-esm-fullstack-project-template-version=` key and at least one `model/*.model` file exists.

#### Scenario: GhibliPOC-like folder is a JUDO project
- **WHEN** a folder has `judo-version.properties` with the template version key and `model/GhibliJudo.model`
- **THEN** the dashboard reports project type `judo` for it and the plugin treats it as a JUDO project

#### Scenario: Marker without the template key
- **WHEN** `judo-version.properties` exists but has no `judo-esm-fullstack-project-template-version=` key, or no `model/*.model` exists
- **THEN** the plugin treats the folder as not a JUDO project

### Requirement: Project root discovery
The plugin SHALL find the JUDO project root as the nearest folder, starting at the session's working folder and walking up, that is a JUDO project root; the walk SHALL stop after the first folder containing `.git` (or at the filesystem root). A positive result MAY be cached for the session; a negative result SHALL be re-checked on each `/judo-init` and `/judo-doctor` call.

#### Scenario: Session started in a subfolder
- **WHEN** the session's working folder is `application/frontend-react/admin` inside a JUDO project
- **THEN** the plugin finds the project root

#### Scenario: JUDO project nested in a larger repository
- **WHEN** a JUDO project lives in `apps/shop/` of a repository whose `.git` is at the repository root, and the session starts in `apps/shop/application`
- **THEN** the plugin finds `apps/shop/` as the project root (the guard and commands work; `worktreeInit` is skipped per `project-overlay`)

#### Scenario: Unrelated folder
- **WHEN** no folder from the working folder up to and including the git root is a JUDO project root
- **THEN** the plugin treats the session as not in a JUDO project

### Requirement: Guard and commands are inactive outside JUDO projects
The command guard SHALL block nothing, and `/judo-init` and `/judo-doctor` SHALL only report "not a JUDO application project" with the missing marker and write nothing, when the session is not in a JUDO project. Skills and subagents are listed in every session of a user-scope install; their descriptions SHALL state that they apply to JUDO application projects only.

#### Scenario: Guard in a non-JUDO folder
- **WHEN** an agent runs `mvn test` in a folder that is not in a JUDO project
- **THEN** the plugin does not block the command

#### Scenario: Commands in a non-JUDO folder
- **WHEN** the user runs `/judo-init` in a folder that is not in a JUDO project
- **THEN** the command reports "not a JUDO application project", names the missing marker, and writes no file

### Requirement: Declared compatibility
The package SHALL declare, as data in `package.json` under `judo.supported`, the minimum JUDO template build timestamp (`20261103_151217`) and the minimum judo-model-cli build timestamp (`20261209_050755`) it supports, and the README SHALL show the same values. Template and judo-cli versions are compared by their `YYYYMMDD_HHMMSS` build timestamp field; a version without such a field is "unknown".

#### Scenario: Declaration present
- **WHEN** `package.json` is read
- **THEN** `judo.supported.template` is `20261103_151217` and `judo.supported.judoCli` is `20261209_050755`

### Requirement: Versioning and publishing
The package SHALL use plain npm semver independent of judoctl version strings, SHALL be released by pushing a `v<semver>` git tag, and the release workflow SHALL publish that exact version publicly to npmjs only after typecheck and tests pass.

#### Scenario: Tag release
- **WHEN** tag `v0.1.0` is pushed and `package.json` version is `0.1.0`
- **THEN** the workflow runs typecheck and tests and publishes `@blackbelt-technology/pi-dashboard-judo-plugin@0.1.0` with public access

#### Scenario: Version mismatch
- **WHEN** tag `v0.1.1` is pushed but `package.json` says `0.1.0`
- **THEN** the workflow fails before publishing and names both versions

### Requirement: License
The repository and package SHALL be licensed MIT: a `LICENSE` file at the root and `"license": "MIT"` in `package.json`.

#### Scenario: License present in the tarball
- **WHEN** the package is packed
- **THEN** the tarball contains `LICENSE` and `package.json` has `"license": "MIT"`
