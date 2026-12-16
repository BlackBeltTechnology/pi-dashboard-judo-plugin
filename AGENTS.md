# pi-dashboard-judo-plugin

pi / pi-dashboard plugin for JUDO projects. Planning stage: read
`openspec/changes/` before changing anything.

## Rules

- Do not port legacy Claude Code assets (`.claude/**`, judospec guards); design pi-native.
- Versions are plain npm semver; never judoctl version strings.
- Per-file records go in the nearest directory `AGENTS.md`, not here.
