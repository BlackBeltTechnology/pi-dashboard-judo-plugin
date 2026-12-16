# Planning brief: pi-dashboard-judo-plugin

Input for the first OpenSpec change. Distilled from the judo-ng explore session
of 2026-12-10 and the decisions taken on 2026-12-16. Not a spec.

## Why

JNG-6380 (template commit `ff913ad`, 2026-10-13) stopped the JUDO template from
generating any agent tooling (`.claude/**`, `judospec/`, `CLAUDE.md`,
`openspec/*`); the template now emits only a one-shot minimal `AGENTS.md`. The
reasons: the generator owns what it writes (checksummed in `.generated-files`,
edits fail `generate-root`), and agent tooling moves much faster than the
template. Its non-goal named the follow-up: a pi plugin takes over agent
behaviour, KB wiring and `/judo-init`. This repo is that plugin.

## Split of ownership

```
JUDO TEMPLATE (Maven, slow)          JUDO PI PLUGIN (npm, fast)
what the BUILD needs                 what the AGENT needs
  ./mvnw / mvnd in judo.sh             skills, subagents, guards
  ./pnpmw + .nodejs pinning            .pi/settings, pipeline, kb json
  vitest/lint lifecycle bindings       judo-blueprint KB wiring
  minimal AGENTS.md (one-shot)         /judo-init, /judo-doctor
  target/judo-cli.jar          ---->   drives judo-cli.jar
upgrade: judo.sh update               upgrade: pi update + overlay lock
         + generate-root
```

## Agent surface of a real project (GhibliPOC), by owner

| Item | Owner |
|---|---|
| `AGENTS.md` root doctrine | JUDO template (`AGENTS.md.hbs`) |
| `.pi/settings.json` `worktreeInit` | JUDO-generic (plugin) |
| `.pi/openspec-pipeline.json`: verify `mvn test`/build, `tests.levels` java-unit / integration | JUDO-generic (plugin) |
| same file: extra levels (frontend-custom, rust, gcp), `baseBranch` | project |
| `.pi/dashboard/knowledge_base.json`: source `.` + judo-blueprint git source (prio 0), `*.md`/`*.adoc`, DOX doctrine | JUDO-generic (plugin) |
| `openspec/config.yaml` context + rules | mostly project; the rule "no direct `.model` XML reads, use judo-cli only" is JUDO-generic |
| `.agents/skills/openspec-*` | OpenSpec CLI |
| project skills (e.g. `ghibli-gcp`) | project |
| `agent-docs/{model,backend,frontend,...}` | JUDO-generic knowledge (judo-blueprint / KB) |
| `judo-version.properties` | JUDO platform pins (template) |

## Decisions

| # | Decision |
|---|---|
| 1 | Versioning: plain npm semver, independent of judoctl version strings. The plugin is consumed by the pi-dashboard stack, not by the application. |
| 2 | Published to npmjs. |
| 3 | No port of the legacy Claude Code assets (18 `judo-*` agents, judospec Python guards / validators / scripts). Designed pi-native from scratch. The legacy set stays only in template history (`ff913ad^`) and must never return to template `develop`. |
| 4 | One npm package carrying both the `pi` and `pi-dashboard-plugin` manifest fields (with a `projectTypes` marker for JUDO apps). |
| 5 | Name: `pi-dashboard-judo-plugin`. |
| 6 | Own repo; judo-ng registers it as a submodule. |
| 7 | Version floats (latest compatible via `pi update`); the plugin declares the template / judo-cli range it supports. A recorded minimum, if any, only makes `/judo-doctor` warn. |
| 8 | Existing projects adopt through an idempotent `/judo-init` and an overlay lock, not only new projects. |
| 9 | The plugin ships before pre-6380 projects (e.g. GhibliPOC, compsych-letter-*) upgrade the template; otherwise `generate-root` deletes their `.claude/**` and `agent-docs/**` with nothing to replace them. |
| 10 | Build tool: judo-ng change `mvnd-default` makes mvnd the default in `judo.sh` (supersedes the 2026-12-10 `./mvnw`-default decision). Guards must follow that change, not block `mvnd`. Guards inspect only commands the agent runs directly, never the inside of `judo.sh`. |

## Overlay model (proposed, mirrors the generator's ownership states)

```
state       generator (template)              plugin overlay
--------------------------------------------------------------------------
tracked     .generated-files checksum         .pi/judo/overlay.lock (sha)
            overwrite if untouched            overwrite if untouched
            FAIL if edited                    3-way diff + ask if edited
one-shot    .generator-ignore                 mode "once" (AGENTS.md DOX block,
                                              openspec/config.yaml stub)
user delta  generator-overrides/*.fragment    mode "merge": JUDO-owned keys in
            + full *.hbs override             pipeline/kb/settings JSON,
                                              project keys preserved
removed     delete pass                       delete pass (lock knows it)
```

Lock sketch:

```json
{ "overlayVersion": "1.4.0",
  "files": { ".pi/openspec-pipeline.json": { "sha": "...", "mode": "merge" },
             ".pi/agents/judo-model-designer.md": { "sha": "...", "mode": "owned" } } }
```

## `/judo-init` (idempotent; new and existing projects)

- Detect a JUDO app: `pom.xml` + `.generator/` + `judo-version.properties`.
- Classify: fresh → lay the overlay, write the lock; pre-6380 → inventory
  `.claude/**`, `agent-docs/`, `judospec/` and lay the pi-native overlay (no
  port, per decision 3; what happens to the legacy files is an open question);
  adopted → reconcile against the lock.

## `/judo-doctor`

Reports drift: plugin version vs the supported template / judo-cli range,
overlay files edited or missing per the lock, missing KB wiring, toolchain
assumptions.

## Open questions for the proposal

- Which subagents / skills / guards the first version ships (from scratch).
- What `/judo-init` does with the legacy `.claude/**` in pre-6380 projects
  (leave, archive, delete).
- Where judo-blueprint knowledge comes from at runtime (KB git source only, or
  bundled skills too).
- License (JUDO modules use EPL-2.0; pi-dashboard packages use MIT).
- judo-ng submodule path (`tools/pi-dashboard-judo-plugin`?) and whether it
  joins `project-meta.yml` (a wrapper pom like `tools/judo-jsl-vscode`).
