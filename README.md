# pi-dashboard-judo-plugin

pi / pi-dashboard plugin for JUDO application projects. It provides the agent setup that the
JUDO template no longer generates (JNG-6380): a command guard, JUDO skills and subagents, the
project overlay (`.pi/settings.json`, `.pi/openspec-pipeline.json`, KB wiring to judo-blueprint),
`/judo-init` and `/judo-doctor`.

It is written pi-native; the legacy Claude Code assets (`.claude/**`, judospec guards) are not ported.

## Install

```bash
pi install npm:@blackbelt-technology/pi-dashboard-judo-plugin
```

Install at **user scope** (the default, not `-l`): the dashboard loads plugins and pi indexes
package subagents only from user-scope installs. One install serves every JUDO project on the
machine; outside JUDO projects the guard and commands do nothing.

Prerequisites:

- The pi-dashboard subagents extension, for the `judo-modeler` and `judo-verifier` subagents.
- For projects without `mvnw` (released templates): `mvnd` on the non-interactive `PATH`, because
  the overlay commands and the worktree hook call `mvnd` directly. `/judo-doctor` checks it.

Update the plugin with `pi update npm:@blackbelt-technology/pi-dashboard-judo-plugin`
(plain `pi update` updates only pi itself). The version floats: it is not pinned per project.

A folder is a JUDO project when its `judo-version.properties` has the
`judo-esm-fullstack-project-template-version=` key and `model/*.model` exists. The project root is
found walking up from the session folder, up to the first folder containing `.git`.

## Supported versions

Declared in `package.json` under `judo.supported` and compared by build timestamp:

| | Minimum build timestamp |
|---|---|
| JUDO template (`judo-esm-fullstack-project-template-version`) | `20261103_151217` |
| judo-cli (`judo-model-cli-version`) | `20261209_050755` |

## `/judo-init`

Adopts the project. It prints the project class (`adopted`, `pre-6380`, `fresh`), the plan and
the trust approvals the plan needs, and writes only after confirmation (headless: plan only).

It owns individual keys, not whole files:

| File | Owned keys |
|---|---|
| `.pi/settings.json` | `worktreeInit` (only when the project is the main checkout's root) |
| `.pi/openspec-pipeline.json` (merged only, never created) | `verify.build`, `verify.test`, `tests.levels.java-unit`, `tests.levels.integration` (only with `application/integration-test/pom.xml`) |
| `.pi/dashboard/knowledge_base.json` | the judo-blueprint `sources` entry |

Commands use `./mvnw` when the project has it and `mvnd` otherwise. Every other key and source is
kept. Edited values are never overwritten silently: the plugin asks keep or replace, and a kept
value is not touched again until it or the overlay value changes. The state lives in
`.pi/judo/overlay.lock.json`.

Trust approvals after a change: the dashboard's worktree-init trust for `worktreeInit`,
`openspec-pipeline trust --grant` for changed pipeline commands, and KB remote-source trust for
new remote KB sources.

**Commit the written files**: `.pi/settings.json`, `.pi/openspec-pipeline.json`,
`.pi/dashboard/knowledge_base.json` and `.pi/judo/overlay.lock.json`. Git worktrees contain only
tracked files and `./judo.sh prune` deletes untracked ones.

### Legacy Claude Code files

When `.claude/`, `agent-docs/`, `judospec/` or `CLAUDE.md` exist, `/judo-init` offers to delete
them in two groups (unmodified generated files, and everything else), each after its own
confirmation. **These files are usually gitignored and untracked: deletion is not recoverable
from git.** `.generated-files` is never edited; on templates older than `20261103_151217`,
`./judo.sh generate-root` recreates the generated files until the template is upgraded.

### judo-cli jar

`./judo.sh generate` deletes `target/judo-cli.jar`. `/judo-init` and `/judo-doctor` report the
jar-only restore command (they never run it):

```bash
<mvn> -q -N dependency:copy -Dartifact=hu.blackbelt.judo.runtime:judo-model-cli:<v>:jar:standalone -DoutputDirectory=target -Dmdep.overWriteReleases=true && mv target/judo-model-cli-<v>-standalone.jar target/judo-cli.jar
```

## `/judo-doctor`

Read-only report: adoption, lock tracked by git, drift, overlay updates, plugin version, template
and judo-cli compatibility, judo-cli jar, Maven availability (`command -v mvnd` without `mvnw`),
KB wiring and legacy files. Each `warn` / `fail` names its fix.

## Command guard

Checks every `bash`, `read`, `write`, `edit` and `grep` tool call in a JUDO project. It is a
guardrail for agents, not a sandbox; it inspects the command text, not what scripts run inside.

- Bare `mvn` is blocked; use `./mvnw` (when present) or `mvnd` / `./judo.sh build`.
- With `pnpmw` present, bare `npm`, `npx`, `pnpm` are blocked; use `./pnpmw`.
- Model content: `read` / `write` / `edit` on `*.model`, the `grep` tool on model files, content
  readers (`cat`, `grep`, `rg`, `sed`, `python`, …) on model paths, `git diff` / `git log -p` /
  `git show <rev>:*.model` printing model content, and `cp` / `mv` / redirection into `model/` are
  blocked with the judo-cli alternative. Copies outside `model/` (for judo-cli merges),
  `git add`, `git commit`, `git restore` and listing commands are allowed; judo-cli itself is
  always allowed.
- `judo.sh prune`, `clean`, `import`, `schema-upgrade`, `ignore-checksum`, `-i` /
  `--ignore-checksum` ask for consent; without a UI they are blocked.
- Unparseable commands (unbalanced quotes) and guard errors are blocked.

Commands are split on `&&`, `||`, `;`, `|`, `&` and newlines outside quotes and heredocs; nested
`bash -c`, script operands, `$(...)` and backticks are checked too.

## Skills and subagents

- Skills: `judo-model` (judo-cli workflow), `judo-backend`, `judo-frontend`.
- Subagents: `judo-modeler` (model research and changes through judo-cli; uses judo-blueprint
  through the KB when available) and `judo-verifier` (build and tests once, gaps as tasks, never
  edits sources).

They are listed in every session of a user-scope install; their descriptions say they apply to
JUDO application projects only.

## Development

```bash
npm ci
npm run build   # tsc --noEmit
npm test        # vitest
```

Releases: bump `version` in `package.json`, commit, push a `v<version>` tag. The release workflow
checks the tag against `package.json`, runs build and tests, and publishes to npm through npm
trusted publishing (GitHub OIDC, environment `npm-publish`, no stored token; provenance is
attached automatically). A tag whose version is already on npm skips the publish.

License: MIT.
