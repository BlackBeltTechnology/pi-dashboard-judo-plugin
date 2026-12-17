/**
 * E48: the worktreeInit hook run as the dashboard runs it (`bash -c`, worktree root as cwd),
 * plus local integration checks against an installed pi-agent-dashboard (skipped when absent).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyOverlay, PIPELINE_FILE, worktreeInitValue } from "../src/overlay.ts";
import { BASE_PIPELINE, git, gitInit, makeProject, noGlobal, tmpDir, write } from "./helpers.ts";

const run = (script: string, cwd: string) => spawnSync("bash", ["-c", script], { cwd, encoding: "utf8" });

function repoWithWorktree(): { main: string; wt: string } {
  const main = makeProject();
  write(main, ".gitignore", "target/\n");
  gitInit(main);
  write(main, "target/judo-cli.jar", "the jar");
  const wt = path.join(tmpDir("judo-wt-"), "wt");
  git(main, "worktree", "add", "-q", "-b", "os/x", wt);
  return { main, wt };
}

describe("E48 worktreeInit gate and command under bash -c", () => {
  it("copies the jar even when the build fails, marks success only after a good build, no-op in main", () => {
    const { main, wt } = repoWithWorktree();
    const failing = worktreeInitValue("false") as { gate: string; run: { command: string } };
    const passing = worktreeInitValue("true") as { gate: string; run: { command: string } };

    expect(run(failing.gate, wt).status).toBe(0); // needs init
    run(failing.run.command, wt);
    expect(fs.readFileSync(path.join(wt, "target/judo-cli.jar"), "utf8")).toBe("the jar");
    expect(fs.existsSync(path.join(wt, "target/.judo-worktree-init-ok"))).toBe(false);
    expect(run(failing.gate, wt).status).toBe(0); // still needs init

    expect(run(passing.run.command, wt).status).toBe(0);
    expect(fs.existsSync(path.join(wt, "target/.judo-worktree-init-ok"))).toBe(true);
    expect(run(passing.gate, wt).status).toBe(1); // initialized

    expect(run(passing.run.command, main).status).toBe(0);
    expect(fs.readFileSync(path.join(main, "target/judo-cli.jar"), "utf8")).toBe("the jar");
  });
});

const PD = process.env.PI_AGENT_DASHBOARD_DIR ?? path.join(os.homedir(), "Project", "pi-agent-dashboard");
const hookReader = path.join(PD, "packages/shared/src/worktree-init-hook.ts");
const pipelineCli = path.join(PD, "packages/openspec-pipeline/dist/cli.js");

describe("local integration with pi-agent-dashboard", () => {
  it.skipIf(!fs.existsSync(hookReader))("the dashboard's hook reader accepts the worktreeInit value", async () => {
    const mod = (await import(hookReader)) as { normalizeHook(h: unknown): unknown };
    expect(mod.normalizeHook(worktreeInitValue("./mvnw"))).toEqual(worktreeInitValue("./mvnw"));
  });

  it.skipIf(!fs.existsSync(pipelineCli))("openspec-pipeline config --json resolves a merged pipeline file", async () => {
    const root = makeProject({ mvnw: true, integration: true, pipeline: { ...BASE_PIPELINE, git: { baseBranch: "develop" } } });
    gitInit(root);
    await applyOverlay(root, { pluginVersion: "0.1.0", globalKbPath: noGlobal() });
    expect(fs.existsSync(path.join(root, PIPELINE_FILE))).toBe(true);
    const r = spawnSync("node", [pipelineCli, "config", "--json"], { cwd: root, encoding: "utf8" });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    const cfg = JSON.parse(r.stdout);
    expect(cfg.verify.test).toBe("./mvnw test");
    expect(cfg.tests.levels.integration.category).toBe("L2");
  });
});
