# Design: add-judo-plugin-v1

## Context

See `proposal.md` for motivation and `docs/planning-brief.md` for the decision record. The repository holds only planning files; there is no code yet. Facts that shape the design (paths: **PI** = `pi-agent-dashboard/node_modules/@earendil-works/pi-coding-agent`, **PD** = `pi-agent-dashboard`, **SA** = `pi-dashboard-subagents`, **TPL** = `judo-ng/template/judo-esm-fullstack-project-template`):

- pi packages declare `extensions`, `skills`, `prompts`, `themes` in the `pi` field; there is no `agents` key (PI/docs/packages.md:63-83). pi packages go in `peerDependencies: "*"` (PI/docs/packages.md:104-116). `pi update` alone updates pi itself; a package is updated with `pi update <source>` (PI/docs/cli.md:275-281).
- A pi extension blocks a tool call from the `tool_call` event by returning `{ block: true, reason }`; `isToolCallEventType("bash", event)` gives a typed `event.input.command` (PI/docs/extensions.md:975-1004; PI/examples/extensions/permission-gate.ts:13-31). `ctx.hasUI` is false in `-p` / JSON modes (PI/docs/extensions.md:1175-1177). pi also has a built-in `grep` tool (PI/docs/cli.md:151).
- Subagent definitions are looked up in `<cwd>/.pi/agents/`, `~/.pi/agent/agents/`, the subagents extension's own `agents/`, then `<installedPath>/agents/` of installed pi packages, first match wins; package agents are indexed only for user-scope packages (SA/extensions/agent.ts:226, 256-264). Child sessions run with `noSkills: true` (SA/extensions/agent.ts:582); `tools:` must be a YAML list and is filtered against the child session's own active tools (SA/extensions/agent.ts:2553-2558), so `kb_search` exists only when the child loads the KB extension.
- The dashboard loads plugins only from user-scope sources (PD/docs/architecture.md:1518-1537). A `pi-package` plugin without `hostApi` is refused (PD/packages/dashboard-plugin-runtime/src/server/host-api-gate.ts:32-44, loader.ts:782-797); the current host API is `3.0.0` (raised in pi-agent-dashboard #1349) (PD/packages/shared/src/dashboard-plugin/host-api.ts:14). A manifest `bridge` entry loads in every session (PD/openspec/specs/dashboard-plugin-loader/spec.md:546-566).
- `projectTypes`: at most 8 types, 1-16 markers, 1-3 segments, `*` inside a segment only (PD/openspec/specs/dashboard-plugin-loader/spec.md:2071-2105).
- `worktreeInit.run` must be an object `{type: "script", command}`; a string is rejected (PD/packages/shared/src/worktree-init-hook.ts:28-52). The dashboard reads the hook only from the git toplevel's `.pi/settings.json` (PD/packages/server/src/git-worktree/git-operations.ts:1548-1551) and runs gate and command with `bash -c` in the worktree root (PD/packages/server/src/git-worktree/worktree-init.ts:99-139, 232); a false gate means "already initialized". A new git KB source needs KB remote-source trust (PD/packages/kb/src/sources.ts:127-133, trust.ts). Worktree-init trust is keyed on the hook hash (PD/packages/server/src/access/pi-trust-live.ts:117); openspec-pipeline trust is keyed on a hash of the config commands (PD/packages/openspec-pipeline/src/trust.ts:5-18).
- KB config: project file over global `~/.pi/dashboard/knowledge_base.json` over defaults; arrays (`sources`) are replaced, not merged (PD/packages/kb/src/config.ts:350-371, 481-508). `.pi/openspec-pipeline.json` has a closed key set, no layering, and defaults (`forge: github`, PRs on) for missing keys (PD/packages/openspec-pipeline/src/config.ts:306, 347, 576-608).
- JUDO apps keep the model in `model/<Name>.model` (TPL `pom.xml.hbs:470`); `judo-version.properties` carries `judo-esm-fullstack-project-template-version=` (GhibliPOC `judo-version.properties:17`). judo-cli is copied to `target/judo-cli.jar` only by `./judo.sh generate-root` with `generateAgentCli=true` (TPL `pom.xml.hbs:530-567`); `./judo.sh generate` runs a root `clean` that deletes it (TPL `judo.sh.hbs:1271-1279`). judo-cli's parallel-work workflow copies the model and merges with `--base` (judo-model-cli `.pi/skills/judo-cli/SKILL.md:54-57, 126`).
- Docker, schema image and Karaf offline zip build unless `-DskipDocker -DskipSchemaDocker -DkarafOfflineZip=false` (TPL application `docker/pom.xml.hbs:21-26`, `schema/pom.xml.hbs:63`, `judo.sh.hbs:892`). `application/integration-test` is not a module of stock projects (TPL `application/.../pom.xml.hbs:278-297`).
- `mvnw` and `pnpmw` come only with JNG-6469 (TPL commit `a1cfd61`, unreleased); released templates call `mvnd` from `judo.sh` (release `20261107_070118`, `judo.sh.hbs:836-855`), with mvnd supplied by the project's `.sdkmanrc` that only `judo.sh` applies (`judo.sh.hbs:1040-1049`); whether mvnd is on a non-interactive PATH is machine-dependent. GhibliPOC added `mvnw` by hand, has no `pnpmw`, and gitignores `.claude/**` and `CLAUDE.md` (`.gitignore:101, 275`).
- `.generated-files` lines are `path,md5` (GhibliPOC `.generated-files:1`). The generator deletes files it no longer generates unless ignored (`judo-generator-commons/README.md:300-356`). JNG-6380 reached develop with PR #174 (`01a340e`); the first develop release is `v1.0.0.20261103_151217_01a340ec_develop`.

## Goals / Non-Goals

**Goals:**
- One user-scope install whose guard and commands act only in JUDO projects.
- Adoption that never loses a project setting, never half-writes, and can be re-run any time.
- A guard whose rules are a small, testable pure function with no false positives on normal JUDO work.
- Works on projects from released templates (no `mvnw`/`pnpmw`) and on JNG-6469 projects.

**Non-Goals:**
- Any dashboard UI, server routes or configSchema (no `client`, `server`, `bridge`).
- Per-project version pinning of the plugin (the version floats).
- Changing the JUDO template, judo-cli, judo-blueprint or pi-dashboard.
- Porting or converting the legacy Claude Code agents, guards or scripts.
- Creating `.pi/openspec-pipeline.json` (owned by the `setup-openspec-pipeline` skill) or overlaying `AGENTS.md` / `openspec/config.yaml`.
- Making the guard a sandbox: it is a guardrail against agent mistakes, not against a determined bypass.
- Hiding skills and agents outside JUDO projects (pi has no per-folder skill filter for user-scope packages).

## Decisions

### D1: Extension ships through `pi.extensions`, not a manifest `bridge`
Both would load into every session; shipping both registers commands twice (`/judo-init:1`). `pi.extensions` also works for plain pi users without the dashboard. The `pi-dashboard-plugin` field contributes only the `judo` project type, with `hostApi: "^3.0.0"` (required for `pi-package` plugins) and `claims: []`.
*Alternative:* `bridge` only. Rejected: ties the guard to the dashboard being installed and enabled.

### D2: User-scope install, activation per project root
Package agents and dashboard plugins only load at user scope, so the plugin is installed globally and decides per call whether it is in a JUDO project. `detect.ts` walks up from `ctx.cwd`, checking each folder for the JUDO markers, and stops after the first folder containing `.git`. Positive results are cached per root for the session; negatives are re-checked by the commands. Skills and agents are listed everywhere; their descriptions say "JUDO application projects only".
*Alternative:* project-scope install (`pi install -l`). Rejected: package agents would not be found and the dashboard half would not load.

### D3: Package layout and runtime
```
package.json         pi: {extensions:["src/extension.ts"], skills:["skills"]};
                     pi-dashboard-plugin; judo.supported {template, judoCli}
agents/              judo-modeler.md, judo-verifier.md
skills/              judo-model/, judo-backend/, judo-frontend/ (SKILL.md each)
src/extension.ts     registers /judo-init, /judo-doctor, tool_call guard (thin adapters)
src/detect.ts        project root, JUDO detection, classification, .generated-files, legacy inventory
src/shell.ts         quote/heredoc-aware tokenizer -> simple commands (nested -c, script operand, $(), ``)
src/guard.ts         pure: (call, projectFacts) -> allow | block(reason) | consent(reason)
src/overlay.ts       pure planOverlay; applyOverlay does the guarded writes
src/doctor.ts        pure: (project state) -> checks
src/version.ts       JUDO build-timestamp parsing and comparison
test/**/*.test.ts    vitest
```
TypeScript source ships as-is and is loaded by pi (as `PD/packages/untrusted-content-guard` does with `pi.extensions: ["src/extension.ts"]`). `npm run build` is `tsc --noEmit` (strict, `erasableSyntaxOnly`, TypeScript >= 5.8). `@earendil-works/pi-coding-agent` is a `"*"` peer dependency (optional) and a dev dependency for types. `package-lock.json` is committed for `npm ci`. No runtime dependencies.

### D4: Overlay as key-level ownership with a stateful lock
The overlay owns keys, not files: `worktreeInit`, `verify.build`, `verify.test`, `tests.levels.java-unit`, `tests.levels.integration`, and one KB `sources` entry. The lock is the only whole file it owns. Each lock record holds `{file, keyPath, state: managed|kept, fileHash, overlayHash}`, SHA-256 over canonical JSON; for the KB entry the `ref` is normalized before hashing so SSH and HTTPS forms are equal. Plan per entry, evaluated top to bottom:

| Condition | Plan |
|---|---|
| precondition fails (no pipeline file, no integration module, nested root for `worktreeInit`) and no record | skipped (reason) |
| record exists, entry dropped from overlay or precondition fails | orphan: drop record; ask to remove the value only if present |
| kept, current hash == fileHash (incl. both absent / `null`) and overlayHash unchanged | kept |
| kept, otherwise | conflict |
| no record or managed, current == overlay value | managed, no write (covers adoption and interrupted updates) |
| current absent, no record | create |
| current absent, record exists | conflict (deleted by project) |
| no record, current != overlay | conflict |
| managed, current == fileHash, fileHash == recorded overlayHash, overlay changed | update |
| managed, any other combination | conflict |

Conflicts ask keep/replace; an unanswered conflict keeps the value and the previous record (none if none), so the next run asks again. Keeping an absent value records `fileHash: null`. KB sources added once (`.`, and global sources only when the user opts in) are not owned.
*Alternative:* whole-file ownership with 3-way diff. Rejected: every target file mixes JUDO and project keys (GhibliPOC `.pi/openspec-pipeline.json`).

### D5: Safe, atomic, single-writer apply
`applyOverlay` first parses every target and the lock; any parse error, wrong owned-path type, or symlinked target aborts with no write. When the installed version is lower than `lock.pluginVersion` it asks first (the version floats; the lock is not a pin). It takes `.pi/judo/.apply.lock` with exclusive create (stale after 10 minutes), writes each file via temp file + rename in the same folder, writes the lock last, and removes `.apply.lock`. A crash before the lock is written leaves values equal to the overlay, which the next run records as managed (D4 row 4).

### D6: Overlay values follow the project's toolchain
- `<mvn>` = `./mvnw` when `mvnw` exists, else `mvnd` (what released `judo.sh` already requires). Pipeline commands skip Docker, schema image and Karaf offline zip like `judo.sh build`.
- `integration` level only when `application/integration-test/pom.xml` exists.
- `<mvn>` = `mvnd` relies on mvnd being on the non-interactive PATH; `/judo-doctor` checks `command -v mvnd` and the README names the prerequisite.
- `worktreeInit` is written only when the JUDO root is the main checkout's root (first entry of `git worktree list --porcelain`; the dashboard reads hooks only there). Gate `test ! -f target/.judo-worktree-init-ok`; the command first copies `target/judo-cli.jar` from the main worktree (`git worktree list --porcelain` first entry), separated by `;` so a failed build does not prevent it, then builds with the same flags as `verify.build` and touches the marker only on success, so a failed build is offered again. The logic is inline, so a new worktree depends on no untracked file. In the main checkout the copy is a no-op.
- judo-cli restore is jar-only and root-only: `<mvn> -q -N dependency:copy -Dartifact=hu.blackbelt.judo.runtime:judo-model-cli:<v>:jar:standalone -DoutputDirectory=target -Dmdep.overWriteReleases=true && mv target/judo-model-cli-<v>-standalone.jar target/judo-cli.jar` (`-N` keeps it out of the application reactor; the `standalone` classifier is attached by `judo-model-cli/pom.xml:446-447`); `<v>` from `judo-version.properties`; never `generate-root`, which recreates legacy files on pre-cut templates.
- Test levels: L1 runs `<mvn> test -DskipIntegrationTests=true`, L2 `<mvn> test -pl application/integration-test -am`, so the two levels run different suites even though the L1 glob also matches integration test files.
- Global KB sources are offered only when an apply creates the project `sources` list, copied only on explicit opt-in (the KB file is meant to be committed and personal sources may not resolve for teammates), and deduplicated against `.` and judo-blueprint.
- The pipeline file is only merged into, never created: creating it would opt the project into defaults (GitHub forge, PRs) nobody chose.
- The plan states which trusts (worktree-init, openspec-pipeline, KB remote source) need approval because their hashes or sources change.

### D7: Classification reads content; legacy cleanup is a separate step
Template versions are `semver.YYYYMMDD_HHMMSS_sha_branch`; `version.ts` extracts the timestamp and compares lexically; anything without it is unknown. The class (`adopted` / `pre-6380` / `fresh`) only drives reporting. Legacy cleanup runs in every class whenever a legacy path exists: `.generated-files` is parsed as `path,md5`; files listed with a matching MD5 form the generated group, all others (unlisted or modified) the other group; each group is confirmed separately; deletion uses `lstat` (links are unlinked, never followed), then removes folders left empty, and never edits generator indexes. The recreation warning uses the develop cut `20261103_151217`.

### D8: Guard = tokenizer + pure rule table
`shell.ts` honours single/double quotes, escapes and heredocs, splits on `&&`, `||`, `;`, `|`, `&`, newline, and returns simple commands with `argv`, redirections and nested command strings, which are tokenized recursively: the `-c` argument of `bash`/`sh`/`zsh` (including combined short flags containing `c`), their script operand, and `$(...)` / backticks (also inside double quotes). Other quoted text is data. `guard.ts` applies the rules by executable basename after skipping env assignments and `env`/`command`/`time`/`nohup`. `judo.sh` arguments are scanned for subcommands and flags after removing values of its argument-taking tokens `env`, `-dn`/`--dump-name`, `-v`/`--version`, `-ma`/`--maven-argument`, `-o`/`--options` (TPL `judo.sh.hbs:114-235`). The bare-`mvn` alternative names `./mvnw` or `mvnd`; Node rules apply only with `pnpmw`. Model rules block content reads into the agent context (including `git show <rev>:*.model` without stdout redirection, and the `grep` tool by path, glob or cwd) and changes in `model/` (`mv` from or to it, `cp` and redirection into it), but allow `cp` to paths outside `model/` for judo-cli's merge workflow and `git restore`/`git checkout` as deliberate resets. `read`/`write`/`edit`/`grep` tool calls are checked on their path argument. Consent uses `ctx.ui.confirm`; without UI it blocks.
*Alternative:* a shell-parser dependency. Rejected: adds a runtime dependency for a small grammar subset; the tokenizer is fully unit-testable.

### D9: Content written from scratch, smallest useful set
Five items cover the legacy roles worth keeping: `judo-model` + `judo-modeler` (model-designer, model-researcher, blueprint-searcher), `judo-backend` (backend developer/researcher, integration testing), `judo-frontend` (frontend developer/researcher, e2e), `judo-verifier` (verifier, change-backpropagator). Proposal writing, summarizing, archiving and git handling are covered by OpenSpec and the dashboard pipeline. Because subagents load no skills, each agent file carries its own workflow and a YAML `tools` list; `judo-modeler` degrades gracefully without KB tools. A content lint test enforces the shared rules, the tool lists, the JUDO-only descriptions and the absence of Claude Code references.

### D10: Release by tag
GitHub Actions: on push/PR run `npm ci`, `npm run build`, `npm test`. On a `v*` tag additionally check tag == `package.json` version and `npm publish --access public` with an `NPM_TOKEN` secret (created by a maintainer; manual step).

## Seams under test

- `findProjectRoot(cwd)` / `detectJudo(root)` / `classify(root)` / `readGeneratedFiles(root)` / `legacyInventory(root)` - over fixture folders.
- `tokenize(command)` - simple commands with argv, redirections, nested commands.
- `classifyCall(call, facts)` - guard decision (allow / block + reason / consent + reason) for bash, read, write, edit, grep.
- `planOverlay(state, pluginVersion)` - plan rows per the D4 table.
- `applyOverlay(root, plan, answers, pluginVersion)` - writes over a temp folder (atomicity, lock, refusal cases).
- `runDoctor(root, pkg)` - checks over fixture folders; drift is derived from `planOverlay`.
- `compareJudoVersion(a, b)` - timestamp extraction.
- Extension adapters (`/judo-init`, `/judo-doctor`, `tool_call`) driven with a fake `pi` and `ctx` (`hasUI`, `ui.confirm`, `ui.select`, `cwd`).
- `worktreeInit` - read with the dashboard's hook reader and executed with `bash -c` (as the dashboard does) in a temp git repository with a worktree.
- Packed tarball (`npm pack --dry-run --json`), `package.json`, and agent frontmatter parsed as YAML.
- Shipped content files (`skills/**/SKILL.md`, `agents/*.md`) read as text by a content lint test.
- `scripts/check-tag-version.mjs` - tag vs `package.json` version check called by the release workflow.

CI runs only self-contained vitest tests: host shapes (dashboard `worktreeInit` object, pipeline keys) are asserted structurally. Checks that need the dashboard hook reader or the `openspec-pipeline` CLI are local integration tests that skip with a message when those packages are not installed.

## Risks / Trade-offs

- [Deleted legacy files are usually untracked, so deletion is irreversible] → Two confirmation groups, explicit "not recoverable" warning, modified or hand-written files never in the generated group. Kept per the user's decision to delete rather than archive.
- [Skills and agents appear in every session of the machine] → JUDO-only descriptions; content is small. pi offers no per-folder filter for user-scope packages.
- [Package agents need the subagents extension and user scope; KB tools only if the child loads the KB extension] → README prerequisite; `judo-modeler` works without KB tools.
- [Guard misses exotic forms (aliases, scripts written then run)] → Documented as guardrail, not sandbox; nested forms it can see are checked recursively.
- [Overlay values age as the template evolves; JNG-6469 adds `mvnw`] → Values are derived from the project's toolchain at apply time; `/judo-doctor` reports available updates and `/judo-init` moves managed values.
- [Floating version vs shared lock] → An older plugin asks before writing; doctor warns.
- [projectTypes marker `judo-version.properties` alone could match a non-app folder] → The dashboard type is informational; the stricter plugin check decides activation.

## Migration Plan

- New package, no existing users. Install: `pi install npm:@blackbelt-technology/pi-dashboard-judo-plugin`; then `/judo-init` per project and commit the written `.pi/` files.
- Rollback: `pi remove npm:@blackbelt-technology/pi-dashboard-judo-plugin`; project files written by `/judo-init` remain valid plain pi / pipeline / KB configuration and `.pi/judo/` can be deleted by hand. Deleted legacy files are not restorable unless they were committed.
