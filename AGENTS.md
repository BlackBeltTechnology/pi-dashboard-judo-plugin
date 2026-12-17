# pi-dashboard-judo-plugin

pi / pi-dashboard plugin for JUDO application projects. Specs: `openspec/specs/` (after archive) and `openspec/changes/`. Usage: `README.md`.

## Rules

- Do not port legacy Claude Code assets (`.claude/**`, judospec guards); design pi-native.
- Versions are plain npm semver; never judoctl version strings.
- `src/` must stay erasable TypeScript (pi strip-only loading); no runtime dependencies.
- Per-file records go in the nearest directory `AGENTS.md`, not here.

## Layout

- `src/`, `test/`, `scripts/` — per-file records in their `AGENTS.md`.
- `skills/<name>/SKILL.md` and `agents/<name>.md` hold no `AGENTS.md`: pi may load stray `.md` there as a skill or subagent. Their records:
  - `skills/judo-model/SKILL.md` — judo-cli workflow, copy-and-merge, jar-only restore after `./judo.sh generate`.
  - `skills/judo-backend/SKILL.md` — `application/app` custom operations, `.generator-ignore` ownership, integration tests.
  - `skills/judo-frontend/SKILL.md` — `application/frontend-react/<actor>`, regenerate instead of editing, `./pnpmw`.
  - `agents/judo-modeler.md` — self-contained judo-cli subagent, YAML `tools` incl. `kb_search`/`kb_get`, KB optional.
  - `agents/judo-verifier.md` — build+test once to a log, criteria table, no `write`/`edit`, never destructive `judo.sh`.
- Shared rules block must stay identical in every skill/agent (`test/content.test.ts` enforces it).
