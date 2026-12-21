# test/

vitest suites (`npm test`). Row ids `E*`/`X*` refer to `openspec/changes/archive/2026-12-17-add-judo-plugin-v1/test-plan.md`. Global KB path is always a temp path (`noGlobal()`), never the user's file.

| File | Purpose |
|---|---|
| `check-tag-version.test.ts` | E72: `scripts/check-tag-version.mjs` pass/fail on tag vs version. |
| `content.test.ts` | E68–E71: shared rules in every skill/agent, JUDO-only descriptions, YAML `tools` lists, no Claude Code references, judo-model CLI workflow, KB-optional modeler. |
| `detect.test.ts` | E4–E7, E9–E11: detection, root walk, `.generated-files`, classification, legacy groups. |
| `doctor.test.ts` | E59–E67, X7: every doctor check, read-only snapshot, real git for tracking. |
| `extension.test.ts` | E27–E29, X8: registration once, inactive outside JUDO, consent UI/headless, fail-closed guard error. |
| `fake-pi.ts` | `fakePi()` (on/registerCommand/sendMessage recorder), `fakeCtx()`, `toolCall()`. |
| `guard.test.ts` | E12–E26: tokenizer + guard decisions over the spec command examples. |
| `helpers.ts` | `makeProject`, `tmpDir`, `write(Json)`, `git`, `gitInit`, `snapshot` (bytes+mtime), `noGlobal`, version consts. |
| `judo-init.test.ts` | E49–E58, X9: /judo-init plan, confirm, trust notes, report, legacy deletion (173 files, links, warnings), jar restore, partial deletion failure. |
| `overlay.test.ts` | E30–E47, X1–X6: values, merge, KB sources, D4 rows, kept/orphan/unanswered policy, idempotence, older plugin, safe writes. |
| `package.test.ts` | E1–E3: packed tarball, manifest fields, license, `judo.supported`; workflow structure (no actionlint locally); release via npm trusted publishing: env `npm-publish`, `id-token: write`, Node 24, npm@latest, no token, skip when version already published. |
| `version.test.ts` | E8: timestamp comparison BVA, semver. |
| `worktree-init.test.ts` | E48: hook run with `bash -c` in a real git worktree; local integration (skipped when `~/Project/pi-agent-dashboard` or `PI_AGENT_DASHBOARD_DIR` absent): dashboard `normalizeHook`, `openspec-pipeline config --json`. |
