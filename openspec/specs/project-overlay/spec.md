# project-overlay Specification

## Purpose
Defines which parts of a JUDO project's agent configuration the plugin owns, how those parts are merged into project files without losing project settings, and how the overlay lock records them for later updates and drift checks.

## Requirements

### Requirement: Maven command selection
The overlay SHALL use `./mvnw` as the Maven command when `mvnw` exists at the project root, and `mvnd` otherwise (the command released `judo.sh` versions use). In the values below `<mvn>` stands for the selected command.

#### Scenario: Released template without wrapper
- **WHEN** the project has no `mvnw`
- **THEN** every overlay value uses `mvnd`

#### Scenario: Project with wrapper
- **WHEN** the project has `mvnw`
- **THEN** every overlay value uses `./mvnw`

### Requirement: Settings overlay entry
When the JUDO project root is the main checkout's root (first entry of `git worktree list --porcelain`), the overlay SHALL own the `worktreeInit` key of `.pi/settings.json`: a script hook gated on the absence of `target/.judo-worktree-init-ok` that copies `target/judo-cli.jar` from the main worktree, builds with the `verify.build` flags, and writes the marker only on success. Otherwise the entry SHALL be skipped and the reason reported.

#### Scenario: Fresh project gets worktreeInit
- **WHEN** the overlay is applied to a JUDO project without `.pi/settings.json`
- **THEN** `.pi/settings.json` holds exactly `{"worktreeInit": {"gate": "test ! -f target/.judo-worktree-init-ok", "run": {"type": "script", "command": "mkdir -p target; [ -f target/judo-cli.jar ] || cp \"$(git worktree list --porcelain | sed -n '1s/^worktree //p')/target/judo-cli.jar\" target/ 2>/dev/null; <mvn> -q package -DskipTests -DskipDocker -DskipSchemaDocker -DkarafOfflineZip=false && touch target/.judo-worktree-init-ok"}}}` and the dashboard reads it as a valid script hook

#### Scenario: judo-cli in a new worktree
- **WHEN** the hook runs in a fresh git worktree of a project whose main checkout has `target/judo-cli.jar`
- **THEN** the worktree has `target/judo-cli.jar` after the hook, even if the build step fails

#### Scenario: Failed build is retried
- **WHEN** the hook's build step fails in a worktree
- **THEN** `target/.judo-worktree-init-ok` does not exist, so the gate still reports the worktree as needing initialization

#### Scenario: Nested project
- **WHEN** the JUDO project root is `apps/shop/` below the git toplevel
- **THEN** no `worktreeInit` is written and the result names the reason

### Requirement: Pipeline overlay entries
The overlay SHALL own these keys of `.pi/openspec-pipeline.json`: `verify.build` = `<mvn> -q package -DskipTests -DskipDocker -DskipSchemaDocker -DkarafOfflineZip=false`, `verify.test` = `<mvn> test`, and the test level `java-unit` (L1, glob `application/**/src/test/java/**/*Test.java`, cmd `<mvn> test -DskipIntegrationTests=true`).

#### Scenario: Merge into an existing pipeline file
- **WHEN** `.pi/openspec-pipeline.json` exists, `mvnw` exists, and `application/integration-test/pom.xml` exists
- **THEN** the owned keys hold the values above with `./mvnw` and `openspec-pipeline config --json` resolves the file with exit 0

### Requirement: Integration test level
Only when `application/integration-test/pom.xml` exists, the overlay SHALL own the test level `integration` (L2, glob `application/integration-test/src/test/java/**/*IntegrationTest.java`, cmd `<mvn> test -pl application/integration-test -am`).

#### Scenario: No integration-test module
- **WHEN** `application/integration-test/pom.xml` does not exist
- **THEN** no `integration` level is written

### Requirement: Pipeline file is never created
The overlay SHALL merge into an existing `.pi/openspec-pipeline.json` only. When the file does not exist, the pipeline entries SHALL be skipped and the result SHALL say to run the `setup-openspec-pipeline` skill and rerun `/judo-init`.

#### Scenario: No pipeline file
- **WHEN** `.pi/openspec-pipeline.json` does not exist
- **THEN** it is not created and the result names `setup-openspec-pipeline`

### Requirement: KB overlay entry
The overlay SHALL own the `sources` entry of the project `.pi/dashboard/knowledge_base.json` that points to the judo-blueprint repository, with `kind: "git"`, `priority: 0`, `refresh: "manual"`, and `ref` `git@github.com:BlackBeltTechnology/judo-blueprint.git` when the entry is created.

#### Scenario: Fresh project gets the KB sources
- **WHEN** the overlay is applied to a JUDO project without a project or global `knowledge_base.json`
- **THEN** `sources` is `[filesystem ".", git judo-blueprint]` and only the judo-blueprint entry is in the lock

### Requirement: KB sources are not shadowed
Only when an apply creates the project `sources` list (the project file has no non-empty `sources`): the overlay SHALL add a `filesystem` source `.` first unless the project file has a non-empty `roots`, and when the global `~/.pi/dashboard/knowledge_base.json` has `sources`, the plugin SHALL list them (marking local paths) and ask whether to copy them. Copied entries that normalize to `.` or to judo-blueprint are skipped. Without an answer nothing is copied. Added sources are not owned.

#### Scenario: No repeated offer
- **WHEN** `/judo-init` runs again on a project whose `sources` already exist
- **THEN** no copy question is asked and `sources` is unchanged

#### Scenario: Broken global file
- **WHEN** the global `knowledge_base.json` is invalid JSON or a symbolic link
- **THEN** no copy is offered and the result warns about the global file

#### Scenario: Global sources are offered
- **WHEN** the project has no `knowledge_base.json`, the global file has sources `[git "team-docs"]`, and the user chooses to copy them
- **THEN** the project `sources` becomes `[filesystem ".", git "team-docs", git judo-blueprint]`

#### Scenario: Global sources not copied
- **WHEN** the same project is adopted without an answer to the copy question
- **THEN** the project `sources` becomes `[filesystem ".", git judo-blueprint]` and the result lists `team-docs` as hidden for this project

### Requirement: judo-blueprint URL matching
An existing `sources` entry whose `ref` is the SSH or HTTPS URL of the judo-blueprint repository, with or without `.git`, SHALL be treated as the owned entry. Its `ref` form SHALL be kept, and two refs that normalize to the same repository SHALL count as equal values.

#### Scenario: HTTPS entry already present
- **WHEN** `sources` already has `{kind: "git", ref: "https://github.com/BlackBeltTechnology/judo-blueprint", priority: 0, refresh: "manual"}`
- **THEN** the entry is adopted unchanged as the owned entry and no second judo-blueprint entry is added

### Requirement: Merge preserves project content
Applying the overlay SHALL change only the owned keys and SHALL keep every other key of an existing file and its order unchanged. For the KB `sources` list it SHALL change only the owned entry and keep every other source in place and order. For `tests.levels` it SHALL change only the owned level names.

#### Scenario: Project keys survive
- **WHEN** `.pi/openspec-pipeline.json` has `git.baseBranch: "feature/x"`, `forge.kind: "none"` and a test level `rust-unit`, and the overlay is applied
- **THEN** those three values are unchanged

#### Scenario: Other KB sources survive
- **WHEN** `knowledge_base.json` has sources `[filesystem ".", git "other-repo"]` and the overlay is applied
- **THEN** the sources are `[filesystem ".", git "other-repo", git judo-blueprint]` and no other key changes

### Requirement: Overlay lock
After applying the overlay the plugin SHALL write `.pi/judo/overlay.lock.json` holding the plugin version and one record per owned entry that is present in a project file or was kept while absent: file path, owned key path, state `managed` or `kept`, the SHA-256 of the value in the file (`null` for a kept absent value), and the SHA-256 of the overlay value at that time. Skipped entries have no record. The lock is the only file the plugin owns entirely.

#### Scenario: Lock reflects the written values
- **WHEN** the overlay is applied with plugin version `0.1.0`
- **THEN** the lock has `pluginVersion: "0.1.0"` and one `managed` record per present owned entry whose file hash matches the current value

### Requirement: Project edits are never overwritten silently
An owned value SHALL count as a project edit when it differs from the overlay value and either its hash differs from the lock's file hash, or no lock record exists; a deleted owned value with a lock record also counts. For a project edit the plugin SHALL show the current and the overlay value and ask keep or replace; keep SHALL record the entry as `kept`. A `managed` entry whose current value equals the lock's file hash MAY be updated to a new overlay value without asking.

#### Scenario: First adoption with an existing value
- **WHEN** a project without a lock has `verify.test: "mvn test && npm --prefix application/frontend-custom test"` and the overlay is applied
- **THEN** the plugin asks keep or replace before touching `verify.test`

#### Scenario: Managed value follows the overlay
- **WHEN** `verify.build` is `managed`, unchanged since adoption, and a newer plugin version changes its overlay value
- **THEN** the new value is written and reported as updated

### Requirement: Values equal to the overlay
For an entry without a record or with a `managed` record, a value equal to the overlay value SHALL never count as an edit and SHALL be recorded as `managed` without a write. A `kept` record stays `kept`.

#### Scenario: Value already equals the overlay
- **WHEN** a value differs from the lock's file hash but equals the current overlay value (for example after an interrupted update)
- **THEN** it is recorded as `managed` without asking and without a write

### Requirement: Kept entries are never updated automatically
A `kept` entry whose current value and overlay value are both unchanged since it was kept SHALL be reported as kept; when either changed, the plugin SHALL ask keep or replace again.

#### Scenario: Deleted key stays deleted
- **WHEN** the project deleted `worktreeInit`, the user chose keep, and `/judo-init` runs again with the same plugin version
- **THEN** `worktreeInit` is not recreated and no question is asked

#### Scenario: Kept edit survives a plugin update
- **WHEN** the user kept an edited `verify.test`, and a later plugin version changes the overlay value of `verify.test`
- **THEN** the plugin asks again and does not change `verify.test` without an answer

### Requirement: Orphaned lock records
A lock record whose entry is no longer part of the overlay, or whose precondition no longer holds (for example the integration-test module was removed), SHALL be reported as orphaned and its record dropped; when the owned value is still present the plugin SHALL ask whether to remove it, otherwise it SHALL ask nothing.

#### Scenario: Integration module removed
- **WHEN** the lock has a record for `tests.levels.integration` and `application/integration-test/pom.xml` no longer exists
- **THEN** the result reports it as orphaned, asks whether to remove the level, and the new lock has no record for it

### Requirement: Conflict policy without answers
When the overlay is applied without answers, every conflicting entry SHALL keep its current value and its previous lock record (none if it had none), so the next apply asks again; it is reported as "unresolved: edited by project". Orphaned records keep their values, and the remaining entries are applied.

#### Scenario: No answers
- **WHEN** the overlay is applied without answers and one owned value is a project edit
- **THEN** that value is unchanged and reported as "unresolved: edited by project", the other entries are applied, and the next apply asks about that value again

### Requirement: Safe writes
Before writing anything the plugin SHALL parse every target file and the lock; when any of them is not a JSON object, has an owned path of the wrong type, or is a symbolic link, it SHALL write nothing and name the file and the problem. Each file SHALL be written through a temporary file in the same folder and a rename, and the lock SHALL be written last. A second concurrent apply in the same project SHALL be refused while `.pi/judo/.apply.lock` exists and is less than 10 minutes old.

#### Scenario: Invalid JSON
- **WHEN** `.pi/settings.json` contains `{ "a": 1,` (invalid)
- **THEN** no file is written and the result names `.pi/settings.json` as invalid JSON

#### Scenario: Symlinked target
- **WHEN** `.pi/dashboard/knowledge_base.json` is a symbolic link
- **THEN** no file is written and the result names the link

#### Scenario: Concurrent apply
- **WHEN** an apply starts while another apply in the same project holds `.pi/judo/.apply.lock`
- **THEN** the second apply writes nothing and reports that another apply is running

### Requirement: Older plugin asks before writing
When the installed plugin version is lower than the lock's `pluginVersion`, the plugin SHALL say that a newer plugin wrote the overlay, name `pi update npm:@blackbelt-technology/pi-dashboard-judo-plugin`, and SHALL write only after the user confirms; without answers it SHALL write nothing.

#### Scenario: Teammate with an older plugin
- **WHEN** the lock says `pluginVersion: "0.3.0"`, the installed version is `0.2.0`, and the user declines
- **THEN** no file changes and the result names the `pi update npm:…` command

### Requirement: Idempotent apply
Applying the overlay twice with the same plugin version and no edits in between SHALL change no file.

#### Scenario: Second run is a no-op
- **WHEN** the overlay is applied and then applied again
- **THEN** no file's bytes or modification time change and the result reports "up to date"
