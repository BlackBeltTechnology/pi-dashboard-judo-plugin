# Test Plan — add-judo-plugin-v1

Stage: design   Generated: 2026-12-16

Configured levels (`.pi/openspec-pipeline.json` `tests.levels`): only `unit` (category L1, `test/**/*.test.ts`, `npx vitest run`). All automated rows are L1 vitest tests over fixture/temp folders, fake `pi`/`ctx` objects and real `bash`/`git` subprocesses. Rows that need a real pi-dashboard, pi-dashboard-subagents runtime or an npm publish are `manual-only` (post-merge verification).

Hard-gate clarifications resolved before writing (recorded in the specs): guard internal errors fail closed (`command-guard` "Guard errors fail closed"); a failed legacy deletion continues and reports (`judo-init` "Partial legacy deletion failure").

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | plugin-distribution: One package for pi and pi-dashboard | decision-table | L1 | automated | the repository after build | `npm pack --dry-run --json` and parse `package.json` | tarball lists `src/extension.ts`, `agents/judo-modeler.md`, `agents/judo-verifier.md`, `skills/*/SKILL.md`; manifest has `id: "judo"`, `hostApi: "^3.0.0"`, `claims: []`, and none of `bridge`, `client`, `clientBundle`, `server` |
| E2 | plugin-distribution: License | EP | L1 | automated | the repository | `npm pack --dry-run --json` | tarball contains `LICENSE`; `package.json` `license` is `"MIT"` |
| E3 | plugin-distribution: Declared compatibility | EP | L1 | automated | `package.json` | read `judo.supported` | `template` is `"20261103_151217"`, `judoCli` is `"20261209_050755"` |
| E4 | plugin-distribution: JUDO project type | decision-table | L1 | automated | 4 fixtures: (key+model), (key, no model), (no key, model), (no file) | `detectJudo(root)` | only (key+model) returns true; the others return false with the missing marker named (`model/*.model`, template key, `judo-version.properties`) |
| E5 | plugin-distribution: Project root discovery | state-transition | L1 | automated | GhibliPOC-shaped fixture with `.git` at its root | `findProjectRoot("<root>/application/frontend-react/admin")` | returns `<root>` |
| E6 | plugin-distribution: Project root discovery | EP | L1 | automated | repo with `.git` at top and JUDO project in `apps/shop/` | `findProjectRoot("<repo>/apps/shop/application")` | returns `<repo>/apps/shop` |
| E7 | plugin-distribution: Project root discovery | BVA | L1 | automated | JUDO markers in the parent folder of a git repository root; cwd inside that repository | `findProjectRoot(cwd)` | returns none (walk stops at the folder containing `.git`) |
| E8 | plugin-distribution: Declared compatibility | BVA | L1 | automated | versions `1.0.0.20261103_151216_x_develop`, `1.0.0.20261103_151217_x_develop`, `1.0.0.20261103_151218_x_develop`, `1.0.4-SNAPSHOT` | `compareJudoVersion(v, "20261103_151217")` | lower, equal, higher, unknown |
| E9 | judo-init: Generator index format | EP | L1 | automated | `.generated-files` lines `.claude/agents/judo-archiver.md,00f41b0b0000000000000000000000ab` and `CLAUDE.md` | `readGeneratedFiles(root)` | entries `{path: ".claude/agents/judo-archiver.md", md5: "00f41b0b0000000000000000000000ab"}` and `{path: "CLAUDE.md", md5: null}` |
| E10 | judo-init: Project classification | decision-table | L1 | automated | fixtures: lock + `.claude/`; no lock + `.generated-files` listing `.claude/x.md`; no lock + only `CLAUDE.md` on disk; none of these | `classify(root)` | `adopted`; `pre-6380` (reason `.generated-files`); `pre-6380` (reason path on disk); `fresh` |
| E11 | judo-init: Legacy Claude Code files are removed only after confirmation | decision-table | L1 | automated | `.claude/a.md` listed with matching MD5, `.claude/settings.json` listed with different MD5, `.claude/settings.local.json` unlisted | `legacyInventory(root)` | generated group = [`.claude/a.md`]; other group = [`.claude/settings.json`, `.claude/settings.local.json`]; counts 1 and 2 |
| E12 | command-guard: Command splitting | EP | L1 | automated | project with `mvnw`; commands `git commit -m "fix; npm install no longer needed"` and `grep -E "mvn\|npm" README.md` | `classifyCall` | both `allow` |
| E13 | command-guard: Command splitting | EP | L1 | automated | `git commit -m "$(cat <<'EOF'` newline `mvn test is replaced` newline `EOF` newline `)"` | `classifyCall` | `allow` |
| E14 | command-guard: Nested commands | EP | L1 | automated | project with `mvnw`; `bash -c "mvn test"`, `bash -lc "mvn test"`, `echo ok` + newline + `mvn test`, `/usr/bin/mvn test`, `FOO=1 env mvn test` | `classifyCall` each | each `block` with reason naming `./mvnw test` |
| E15 | command-guard: Command splitting | EP | L1 | automated | `echo "abc` | `classifyCall` | `block` with reason containing "plain command" |
| E16 | command-guard: Toolchain commands | decision-table | L1 | automated | `mvn test` with `mvnw` present / absent | `classifyCall` | present: `block` naming `./mvnw test`; absent: `block` naming `mvnd test` and `./judo.sh build` |
| E17 | command-guard: Toolchain commands | decision-table | L1 | automated | `cd application/frontend-react/admin && npm install` with `pnpmw` present; `npm --prefix application/frontend-custom test` with `pnpmw` absent | `classifyCall` | first `block` naming `./pnpmw`; second `allow` |
| E18 | command-guard: Toolchain commands; Scope of the guard | EP | L1 | automated | `./mvnw -q package`, `mvnd -q compile`, `./pnpmw -C application/frontend-react/admin test`, `java -jar target/judo-cli.jar -m model/App.model graphql "$(cat query.gql)"`, `./judo.sh build` | `classifyCall` each | each `allow` |
| E19 | command-guard: Model content protection | EP | L1 | automated | `grep -n Entity model/App.model`, `rg Entity model/`, `cat model/App.model`, `python3 x.py model/App.model` | `classifyCall` each | each `block` with reason naming `java -jar target/judo-cli.jar -m model/App.model query` |
| E20 | command-guard: Model content protection | EP | L1 | automated | `read`, `write`, `edit` tool calls with path `model/App.model` | `classifyCall` each | each `block` with the judo-cli alternative |
| E21 | command-guard: grep tool on model files | decision-table | L1 | automated | grep tool `{path: "model/App.model"}`, `{glob: "*.model"}`, `{}` with cwd `<root>/model`, `{path: "application", glob: "*.java"}` | `classifyCall` each | first three `block`; last `allow` |
| E22 | command-guard: Git output of model content | decision-table | L1 | automated | `git diff model/App.model`, `git diff --stat model/App.model`, `git log -p model/App.model`, `git show HEAD:model/App.model`, `git show HEAD:model/App.model 2>/dev/null`, `git show HEAD:model/App.model > /tmp/base.model` | `classifyCall` each | block, allow, block, block, block, allow |
| E23 | command-guard: Model content protection; Model copies for parallel work | decision-table | L1 | automated | `cp /tmp/x.model model/App.model`, `mv model/App.model /tmp/a.model`, `echo x > model/App.model`, `cp model/App.model /tmp/worker-a.model` | `classifyCall` each | block, block, block, allow |
| E24 | command-guard: Allowed model file operations | EP | L1 | automated | `ls model/`, `git add model/App.model && git commit -m "model change"`, `git restore model/App.model`, `wc -c model/App.model` | `classifyCall` each | each `allow` |
| E25 | command-guard: Consent for destructive operations | decision-table | L1 | automated | `./judo.sh prune -y`, `bash judo.sh ignore-checksum`, `../judo.sh clean`, `./judo.sh generate -i`, `./judo.sh schema-upgrade`, `./judo.sh import` | `classifyCall` each | each `consent` |
| E26 | command-guard: Consent for destructive operations | EP | L1 | automated | `./judo.sh build -ma "-i"`, `./judo.sh env clean build`, `./judo.sh start -o "clean=1"` | `classifyCall` each | each `allow` (no consent) |
| E27 | plugin-distribution: Guard and commands are inactive outside JUDO projects | EP | L1 | automated | non-JUDO temp folder; fake `ctx` | `tool_call` handler with bash `mvn test` | handler returns no block |
| E28 | command-guard: Consent for destructive operations | decision-table | L1 | automated | `./judo.sh prune -y` in a JUDO project; fake `ctx` with (hasUI, confirm=yes), (hasUI, confirm=no), (no UI) | `tool_call` handler | allowed; blocked; blocked with reason mentioning user consent |
| E29 | plugin-distribution: One package for pi and pi-dashboard | EP | L1 | automated | fake `pi` object recording registrations | load `src/extension.ts` default export | `/judo-init` and `/judo-doctor` registered once each; exactly one `tool_call` handler |
| E30 | project-overlay: Maven command selection | decision-table | L1 | automated | JUDO fixture with / without `mvnw`, existing `{"version":1}` pipeline file | `planOverlay` | with: every command value starts `./mvnw`; without: every command value starts `mvnd` |
| E31 | project-overlay: Settings overlay entry; Pipeline overlay entries; KB overlay entry; Overlay lock | EP | L1 | automated | JUDO fixture with `mvnw`, `.pi/openspec-pipeline.json` = `{"version":1}`, no other `.pi` files, plugin version `0.1.0` | `applyOverlay` | `.pi/settings.json` equals the spec's `worktreeInit` object (with `worktreeInit` key); pipeline has `verify.build`, `verify.test`, `tests.levels.java-unit` with cmd `./mvnw test -DskipIntegrationTests=true`; KB `sources` = [filesystem `.`, git judo-blueprint]; lock `pluginVersion` `0.1.0` with one `managed` record per written entry |
| E32 | project-overlay: Integration test level | decision-table | L1 | automated | same fixture with / without `application/integration-test/pom.xml` | `applyOverlay` | with: `tests.levels.integration.cmd` = `./mvnw test -pl application/integration-test -am`; without: no `integration` key |
| E33 | project-overlay: Pipeline file is never created | EP | L1 | automated | JUDO fixture without `.pi/openspec-pipeline.json` | `applyOverlay` | file does not exist afterwards; result entry reason contains `setup-openspec-pipeline` |
| E34 | project-overlay: Settings overlay entry | EP | L1 | automated | repo with `.git` at top, JUDO project in `apps/shop/` | `planOverlay` for `apps/shop` | `worktreeInit` entry `skipped` with reason naming the main checkout root |
| E35 | project-overlay: Merge preserves project content | EP | L1 | automated | pipeline file with `git.baseBranch: "feature/x"`, `forge.kind: "none"`, level `rust-unit`, keys in a known order | `applyOverlay` | those values unchanged; key order of untouched keys unchanged |
| E36 | project-overlay: Merge preserves project content; judo-blueprint URL matching | EP | L1 | automated | KB `sources` [filesystem `.`, git `other-repo`, git `https://github.com/BlackBeltTechnology/judo-blueprint` priority 0 refresh manual] | `applyOverlay` | `sources` identical (same order, HTTPS ref kept, no second blueprint entry); lock records the HTTPS entry as `managed` |
| E37 | project-overlay: KB sources are not shadowed | state-transition | L1 | automated | no project KB file; global sources [git `team-docs`, filesystem `.`, git `git@github.com:BlackBeltTechnology/judo-blueprint.git`] | `applyOverlay` with answer copy=yes, then again with no answers | first: `sources` = [`.`, `team-docs`, blueprint] (duplicates skipped); second: no copy question, file bytes unchanged |
| E38 | project-overlay: KB sources are not shadowed | EP | L1 | automated | no project KB file; global sources [git `team-docs`] | `applyOverlay` without answers | `sources` = [`.`, blueprint]; result lists the unanswered copy offer; nothing copied |
| E39 | project-overlay: (design D4 table) | decision-table | L1 | automated | one fixture per D4 row (10 rows) | `planOverlay` | each fixture yields exactly its row's plan: skipped, orphan, kept, managed-no-write, create, conflict (deleted), conflict (no record), update, conflict (managed other), conflict (kept other) |
| E40 | project-overlay: Kept entries are never updated automatically | state-transition | L1 | automated | adopted fixture; user edits `verify.test`; apply with answer keep; rerun same version; rerun with changed overlay value; rerun where new overlay value equals the kept value | `applyOverlay` sequence | record `kept`; second run no question; third run asks; fourth run record stays `kept` |
| E41 | project-overlay: Kept entries are never updated automatically; Overlay lock | state-transition | L1 | automated | adopted fixture; user deletes `worktreeInit`; apply with answer keep; rerun | `applyOverlay` twice | lock record `kept` with `fileHash: null`; rerun asks nothing and `worktreeInit` stays absent |
| E42 | project-overlay: Project edits are never overwritten silently | EP | L1 | automated | `managed` `verify.build` unchanged since adoption; newer overlay value | `applyOverlay` | value replaced with the new overlay value; result `updated` |
| E43 | project-overlay: Values equal to the overlay | EP | L1 | automated | `managed` record whose value differs from `fileHash` but equals the current overlay value | `planOverlay` | `managed`, no write, no question |
| E44 | project-overlay: Conflict policy without answers | state-transition | L1 | automated | no lock; `verify.test: "mvn test && npm --prefix application/frontend-custom test"` | `applyOverlay` without answers, then again without answers | value unchanged both times; reported "unresolved: edited by project" both times; no lock record for `verify.test` |
| E45 | project-overlay: Orphaned lock records | decision-table | L1 | automated | lock record for `tests.levels.integration`, pom removed; value present / value absent | `applyOverlay` | present: question asked; absent: no question; new lock has no `integration` record in both |
| E46 | project-overlay: Idempotent apply | EP | L1 | automated | freshly adopted fixture | `applyOverlay` again | every file's bytes and mtime unchanged; result "up to date" |
| E47 | project-overlay: Older plugin asks before writing | decision-table | L1 | automated | lock `pluginVersion` `0.3.0`, installed `0.2.0`; answer decline / no answers | `applyOverlay` | no file changes in both; result contains `pi update npm:@blackbelt-technology/pi-dashboard-judo-plugin` |
| E48 | project-overlay: Settings overlay entry; judo-cli in worktrees | state-transition | L1 | automated | temp git repo with `target/judo-cli.jar` in the main checkout and a linked worktree; `<mvn>` replaced by `false`, then `true` | run gate and command with `bash -c` in the worktree, then in the main checkout | `false`: jar copied, no marker, gate exit 0; `true`: marker created, gate exit 1; main checkout: exit 0, jar unchanged |
| E49 | plugin-distribution: Guard and commands are inactive outside JUDO projects | EP | L1 | automated | non-JUDO temp folder; fake `ctx` with UI | `/judo-init` handler | output contains "not a JUDO application project" and the missing marker; folder snapshot unchanged |
| E50 | judo-init: Project classification | EP | L1 | automated | GhibliPOC-shaped pre-6380 fixture | `/judo-init` handler | output contains `pre-6380` and `.generated-files` |
| E51 | judo-init: Confirm before writing | decision-table | L1 | automated | fresh JUDO fixture; fake `ctx` (UI, decline) and (no UI) | `/judo-init` handler | decline: snapshot unchanged; no UI: plan printed, snapshot unchanged, output contains "rerun interactively" |
| E52 | judo-init: Trust notes in the plan | EP | L1 | automated | fixture where the plan changes `worktreeInit`, `verify.test` and adds the blueprint source | `/judo-init` handler (plan display) | plan mentions worktree-init trust, `openspec-pipeline trust` and KB remote-source trust |
| E53 | judo-init: Apply the overlay | EP | L1 | automated | fresh fixture, user confirms | `/judo-init` handler | report lists each entry with created/updated/unchanged/kept/skipped/orphaned and ends with the commit reminder naming the four `.pi` files |
| E54 | judo-init: Legacy Claude Code files are removed only after confirmation; Legacy removal leaves generator indexes alone | state-transition | L1 | automated | `.claude/` with 173 listed matching files plus `settings.local.json` unlisted and `settings.json` modified; confirm generated group only | `/judo-init` handler | the 173 files deleted, empty folders removed, `settings.local.json` and `settings.json` remain, `.generated-files` bytes unchanged |
| E55 | judo-init: Legacy Claude Code files are removed only after confirmation | EP | L1 | automated | adopted fixture with `CLAUDE.md` present | `/judo-init` handler | removal of `CLAUDE.md` is offered |
| E56 | judo-init: Legacy removal does not follow links | EP | L1 | automated | `.claude` symlink to a temp folder outside the project with 2 files; removal confirmed | `/judo-init` handler | link removed; the 2 target files still exist |
| E57 | judo-init: Old template warning | BVA | L1 | automated | template versions `1.0.0.20260903_235856_3b675ffd_develop`, `1.0.0.20261103_151216_x_develop`, `1.0.0.20261103_151217_x_develop`, `1.0.4-SNAPSHOT` | legacy deletion prompt | warning shown, shown, not shown, shown |
| E58 | judo-init: judo-cli availability | decision-table | L1 | automated | no `target/judo-cli.jar`; `judo-model-cli-version=1.1.0.20261209_050755_9febb77c_develop` / property absent; spawn spy | `/judo-init` handler | with version: report contains `-N dependency:copy -Dartifact=hu.blackbelt.judo.runtime:judo-model-cli:1.1.0.20261209_050755_9febb77c_develop:jar:standalone` and `mv target/judo-model-cli-1.1.0.20261209_050755_9febb77c_develop-standalone.jar target/judo-cli.jar`; absent: report says unknown version and names `./judo.sh update`; spawn spy called 0 times; no `generate-root` in the report |
| E59 | judo-doctor: Read-only report | EP | L1 | automated | each doctor fixture | `runDoctor` | folder snapshot (bytes + mtime) unchanged |
| E60 | judo-doctor: Adoption and drift checks | EP | L1 | automated | fixture without lock | `runDoctor` | adoption `fail` fix `/judo-init`; lock tracking, drift, overlay updates, plugin version `skipped` |
| E61 | judo-doctor: Project setup checks | EP | L1 | automated | adopted, committed (git fixture), unedited, supported versions, jar present, no legacy | `runDoctor` | every check `ok` |
| E62 | judo-doctor: Adoption and drift checks | decision-table | L1 | automated | managed `verify.test` edited; kept `verify.test` unchanged; pipeline file created after adoption (no records) | `runDoctor` each | `warn` naming `.pi/openspec-pipeline.json` + `verify.test`; no warning; `warn` naming the unrecorded entries |
| E63 | judo-doctor: Update checks | decision-table | L1 | automated | lock `0.3.0` installed `0.2.0`; managed record with old overlay hash; kept record with old overlay hash | `runDoctor` each | plugin version `warn` with `pi update npm:@blackbelt-technology/pi-dashboard-judo-plugin`; overlay updates `warn` "update available" for both |
| E64 | judo-doctor: Compatibility checks | BVA | L1 | automated | template `1.0.0.20260903_235856_3b675ffd_develop`; judo-cli `1.1.0.20261209_050755_9febb77c_develop`; judo-cli `1.1.0-SNAPSHOT` | `runDoctor` | template `warn` fix `./judo.sh update`; judo-cli `ok`; judo-cli `warn` "unknown version" |
| E65 | judo-doctor: Project setup checks | decision-table | L1 | automated | jar absent; KB blueprint as HTTPS; KB without blueprint; `.claude/` present | `runDoctor` each | judo-cli `warn` with the restore command; KB `ok`; KB `fail` fix `/judo-init`; legacy `warn` fix `/judo-init` |
| E66 | judo-doctor: Maven availability check | decision-table | L1 | automated | no `mvnw`; PATH with / without a fake `mvnd` executable | `runDoctor` | without: Maven availability `warn`; with: `ok` |
| E67 | judo-doctor: Adoption and drift checks | EP | L1 | automated | adopted git fixture where the lock is untracked | `runDoctor` | lock tracking `warn` |
| E68 | judo-agent-content: Shared content rules; No Claude Code references | EP | L1 | automated | `skills/**/SKILL.md`, `agents/*.md` | content lint | every file states each shared rule and a JUDO-only description; no file contains `.claude/`, `PostToolUse`, `CLAUDE.md`; `judo-verifier` forbids destructive `./judo.sh` operations |
| E69 | judo-agent-content: Subagent tool lists | EP | L1 | automated | `agents/judo-modeler.md`, `agents/judo-verifier.md` | parse frontmatter as YAML | `tools` is a list in both; modeler includes `bash`, `read`, `kb_search`, `kb_get`; verifier contains neither `write` nor `edit` |
| E70 | judo-agent-content: Shipped skills | EP | L1 | automated | `skills/judo-model/SKILL.md` | content check | contains `java -jar target/judo-cli.jar -m model/<Name>.model`, `query`, `graphql`, `create`, `update`, `delete`, `validate`, `save`, `discard`, `merge`, one-writer rule, `./judo.sh generate`, that generate removes `target/judo-cli.jar`, the `dependency:copy` restore command; does not recommend `generate-root` for the jar |
| E71 | judo-agent-content: Knowledge base use in subagents | EP | L1 | automated | `agents/judo-modeler.md` | content check | prompt instructs continuing without the knowledge base and saying so when `kb_search` is unavailable |
| E72 | plugin-distribution: Versioning and publishing | decision-table | L1 | automated | tag-version check script; (tag `v0.1.0`, version `0.1.0`), (tag `v0.1.1`, version `0.1.0`) | run the script | first exit 0; second exit non-zero with output naming `v0.1.1` and `0.1.0` |

### Performance

None: the specs define no latency, throughput or memory budget.

### Frontend-quirk

None: the plugin has no UI.

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | project-overlay: Safe writes | fault-injection (abort) | L1 | automated | `.pi/settings.json` = `{ "a": 1,` | `applyOverlay` | no file written (snapshot unchanged); result names `.pi/settings.json` as invalid JSON |
| X2 | project-overlay: Safe writes | fault-injection (abort) | L1 | automated | pipeline file `[]`; separately pipeline `{"version":1,"verify":null}` | `applyOverlay` | no write in both; result names the file and the problem (not an object / wrong type at `verify`) |
| X3 | project-overlay: Safe writes | fault-injection (abort) | L1 | automated | `.pi/dashboard/knowledge_base.json` is a symbolic link | `applyOverlay` | no write; result names the link |
| X4 | project-overlay: Safe writes | BVA | L1 | automated | `.pi/judo/.apply.lock` with mtime 9 min 59 s ago / 10 min 1 s ago | `applyOverlay` | first: no write, "another apply is running"; second: apply proceeds |
| X5 | project-overlay: Safe writes; Values equal to the overlay | fault-injection (abort) | L1 | automated | rename of the second target file fails during apply | `applyOverlay`, then `applyOverlay` again without the fault | first: lock not written, the second file unchanged; rerun: no conflict question, all entries `managed` |
| X6 | project-overlay: KB sources are not shadowed | fault-injection (abort) | L1 | automated | global `knowledge_base.json` invalid JSON; separately a symbolic link | `applyOverlay` on a project without KB file | no copy offer; result warns about the global file; project `sources` = [`.`, blueprint] |
| X7 | judo-doctor: Read-only report | fault-injection (abort) | L1 | automated | `.pi/openspec-pipeline.json` invalid JSON | `runDoctor` | a `fail` check naming `.pi/openspec-pipeline.json`; snapshot unchanged |
| X8 | command-guard: Guard errors fail closed | fault-injection (abort) | L1 | automated | file reader stub throws EACCES for `judo-version.properties` (after a JUDO root was detected) | `tool_call` handler with `./mvnw test` | call blocked; reason starts `JUDO guard error:` |
| X9 | judo-init: Partial legacy deletion failure | fault-injection (abort) | L1 | automated | delete stub throws EACCES for one of 5 confirmed files | legacy deletion | the other 4 files deleted; report lists the failed path with "permission denied"; overlay result unchanged |

### Manual-only (post-merge)

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | plugin-distribution: One package for pi and pi-dashboard ("Dashboard loads the plugin") | install check | — | manual-only | published package, a machine with pi-dashboard | `pi install npm:@blackbelt-technology/pi-dashboard-judo-plugin`, restart dashboard, open GhibliPOC folder | dashboard plugin list shows `judo` loaded with no host-api error; folder shows project type `judo` [needs a real dashboard; no harness in this repo] |
| M2 | judo-agent-content: Shipped subagents | install check | — | manual-only | user-scope install with pi-dashboard-subagents | spawn subagent type `judo-modeler`; then add project `.pi/agents/judo-modeler.md` and spawn again | first uses the package definition; second uses the project file [needs the subagents runtime] |
| M3 | judo-agent-content: Shipped skills ("Skills are listed") | install check | — | manual-only | user-scope install | start a pi session | `judo-model`, `judo-backend`, `judo-frontend` listed with JUDO-only descriptions [needs a real pi session] |
| M4 | plugin-distribution: Versioning and publishing ("Tag release") | release check | — | manual-only | `NPM_TOKEN` secret configured, version `0.1.0` | push tag `v0.1.0` | workflow publishes `@blackbelt-technology/pi-dashboard-judo-plugin@0.1.0` publicly [needs npm credentials] |
| M5 | judo-init: Trust notes in the plan | install check | — | manual-only | GhibliPOC after `/judo-init` | open the dashboard KB settings | judo-blueprint source asks for remote-source trust before indexing [needs a real dashboard] |

---

## Coverage summary

- Requirements covered: 59/59 (every requirement in the six spec files has at least one row)
- Scenarios by class: edge 72 · perf 0 · frontend 0 · error 9 · manual 5
- Scenarios by level: L1 81 · L2 0 · L3 0 · — 5
- Scenarios by disposition: automated 81 · manual-only 5

## New infra needed

- none (vitest only; fixtures under `test/fixtures/`; git and bash subprocesses in temp folders)
