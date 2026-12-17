# judo-init Specification

## Purpose
`/judo-init` adopts a JUDO application project into the plugin-managed agent setup. One idempotent command serves fresh projects, projects generated before JNG-6380, and projects already adopted, and offers removal of legacy Claude Code files whenever they are present.

## Requirements

### Requirement: Generator index format
The plugin SHALL read the root `.generated-files` as lines of `path,md5`, where the path is relative to the project root and the checksum is optional.

#### Scenario: GhibliPOC line
- **WHEN** `.generated-files` has the line `.claude/agents/judo-archiver.md,00f41b0b…`
- **THEN** the plugin reads path `.claude/agents/judo-archiver.md` with that checksum

### Requirement: Project classification
`/judo-init` SHALL classify the project before writing anything: `adopted` when `.pi/judo/overlay.lock.json` exists; otherwise `pre-6380` when `.generated-files` lists a path under `.claude/`, `judospec/` or `agent-docs/` or the path `CLAUDE.md`, or when any of those paths exists; otherwise `fresh`. It SHALL print the class and the reason.

#### Scenario: GhibliPOC is pre-6380
- **WHEN** `.generated-files` lists `.claude/agents/judo-verifier.md` and no lock exists
- **THEN** the class is `pre-6380` with reason naming `.generated-files`

#### Scenario: Post-cut project
- **WHEN** no lock exists and none of the legacy paths is listed or present
- **THEN** the class is `fresh`

### Requirement: Confirm before writing
`/judo-init` SHALL show the list of files it will create or change and SHALL write only after the user confirms. In a session without a UI `/judo-init` SHALL write nothing, print the plan and say to rerun interactively.

#### Scenario: User declines
- **WHEN** the user declines the plan
- **THEN** no file is created or changed

### Requirement: Trust notes in the plan
The plan SHALL note that a changed `worktreeInit` needs worktree-init trust in the dashboard, that changed `.pi/openspec-pipeline.json` commands need `openspec-pipeline trust`, and that every new remote KB source (judo-blueprint, copied global sources) needs KB remote-source trust before it is indexed.

#### Scenario: Trust notes
- **WHEN** the plan changes `worktreeInit` and `verify.test` and adds the judo-blueprint source
- **THEN** the plan names all three trust approvals

#### Scenario: Headless run
- **WHEN** `/judo-init` runs in a session without a UI
- **THEN** it prints the plan, writes nothing and says to rerun interactively

### Requirement: Apply the overlay
After confirmation `/judo-init` SHALL apply the overlay as defined by `project-overlay`, asking for each conflict and orphan, and SHALL report each entry as created, updated, unchanged, kept, skipped or orphaned with the reason, followed by a reminder to commit `.pi/settings.json`, `.pi/openspec-pipeline.json`, `.pi/dashboard/knowledge_base.json` and `.pi/judo/overlay.lock.json`.

#### Scenario: Re-run on an adopted project
- **WHEN** `/judo-init` runs on an `adopted` project with no edits and the same plugin version
- **THEN** it reports every entry unchanged and changes no file

### Requirement: Legacy Claude Code files are removed only after confirmation
Whenever any of `.claude/`, `agent-docs/`, `judospec/`, `CLAUDE.md` exists, in any class, `/judo-init` SHALL list the files in two groups with counts: unmodified generated files (listed in `.generated-files` with a matching checksum) and other files (not listed, or modified since generation). It SHALL state that untracked files are not recoverable from git and delete each group only after its own confirmation.

#### Scenario: Legacy files after adoption
- **WHEN** a project is `adopted` and `CLAUDE.md` exists again
- **THEN** `/judo-init` offers its removal

### Requirement: Legacy removal leaves generator indexes alone
Legacy removal SHALL remove folders left empty and SHALL NOT edit `.generated-files` or any other generator index.

#### Scenario: Delete generated legacy files
- **WHEN** `.claude/` has 173 files, all listed with matching checksums, and the user confirms that group
- **THEN** `.claude/` is removed, `.generated-files` is unchanged, and the report lists the deleted paths

#### Scenario: Modified generated file is in the other group
- **WHEN** `.claude/settings.json` is listed in `.generated-files` but its checksum differs
- **THEN** it is listed in the other group and stays unless that group is confirmed

#### Scenario: Hand-written files need their own confirmation
- **WHEN** `.claude/settings.local.json` is not listed in `.generated-files` and the user confirms only the generated group
- **THEN** `.claude/settings.local.json` stays and the report lists it as kept

### Requirement: Legacy removal does not follow links
Legacy removal SHALL NOT follow symbolic links: a symbolic link is removed as a link, never traversed.

#### Scenario: Symlinked legacy folder
- **WHEN** `.claude` is a symbolic link to a folder outside the project and its removal is confirmed
- **THEN** only the link is removed and the target folder is unchanged

### Requirement: Old template warning
When the template build timestamp in `judo-version.properties` is older than `20261103_151217` (first develop release containing JNG-6380, PR #174) or unknown, `/judo-init` SHALL warn before the legacy deletion confirmation that `./judo.sh generate-root` recreates the generated files until the template is upgraded.

#### Scenario: Old template warning
- **WHEN** `judo-version.properties` has template version `1.0.0.20260903_235856_3b675ffd_develop`
- **THEN** the deletion prompt warns that `generate-root` recreates the files until the template is upgraded

### Requirement: judo-cli availability
`/judo-init` SHALL check that `target/judo-cli.jar` exists and, when it does not, SHALL report the jar-only restore command `<mvn> -q -N dependency:copy -Dartifact=hu.blackbelt.judo.runtime:judo-model-cli:<v>:jar:standalone -DoutputDirectory=target -Dmdep.overWriteReleases=true && mv target/judo-model-cli-<v>-standalone.jar target/judo-cli.jar`, where `<v>` is `judo-model-cli-version` from `judo-version.properties`. It SHALL NOT run the command or recommend `generate-root` for this.

#### Scenario: Missing jar
- **WHEN** `target/judo-cli.jar` is absent and `judo-model-cli-version` is `1.1.0.20261209_050755_9febb77c_develop`
- **THEN** the report shows the restore command with that version and `-N`, and no build runs

#### Scenario: Unknown judo-cli version
- **WHEN** `target/judo-cli.jar` is absent and `judo-version.properties` has no `judo-model-cli-version`
- **THEN** the report says the version is unknown and names `./judo.sh update`

### Requirement: Partial legacy deletion failure
When a confirmed legacy file or folder cannot be deleted, `/judo-init` SHALL continue deleting the rest of the confirmed group and SHALL list every path that failed with its reason; the overlay result is unaffected.

#### Scenario: One file cannot be deleted
- **WHEN** the generated group is confirmed and one of its files cannot be deleted (permission denied)
- **THEN** all other files of the group are deleted and the report lists that file with "permission denied"
