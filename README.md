# pi-dashboard-judo-plugin

pi / pi-dashboard plugin for JUDO projects. It provides the agent setup that the
JUDO template no longer generates (JNG-6380): skills, subagents, guards,
`.pi/settings.json`, `openspec-pipeline.json`, KB wiring to judo-blueprint,
`/judo-init` and `/judo-doctor`.

Status: planning. The design lives in `openspec/changes/`.

## Decisions

- Versioning: plain npm semver, independent of judoctl versions (the plugin is
  consumed by the pi-dashboard stack, not by the generated application).
- Published to npmjs as one package carrying both the `pi` and
  `pi-dashboard-plugin` manifest fields.
- Version floats; the plugin declares the template / judo-cli range it supports.
- Written pi-native. The legacy Claude Code assets (`.claude/**`, removed from the
  template in JNG-6380) are not ported.
- Registered in judo-ng as a submodule.
