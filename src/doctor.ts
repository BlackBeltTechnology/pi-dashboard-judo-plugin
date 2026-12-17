/**
 * `/judo-doctor`: a read-only health report of a JUDO project's agent setup.
 * Every `warn` / `fail` carries the command that fixes it. Drift is derived from `planOverlay`.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import {
  CLI_KEY,
  findProjectRoot,
  type Fs,
  hasLegacy,
  LOCK_FILE,
  missingMarker,
  PROPERTIES_FILE,
  readProperties,
  realFs,
  TEMPLATE_KEY,
} from "./detect.ts";
import { judoCliStatus } from "./init.ts";
import {
  isBlueprintSource,
  KB_FILE,
  overlayEntries,
  planOverlay,
  readOverlayState,
  type ReadOptions,
  UPDATE_COMMAND,
  valueHash,
} from "./overlay.ts";
import { compareJudoVersion, compareSemver } from "./version.ts";

export type CheckStatus = "ok" | "warn" | "fail" | "skipped";

export interface Check {
  name: string;
  status: CheckStatus;
  reason: string;
  fix?: string;
}

export interface Supported {
  template: string;
  judoCli: string;
}

export interface DoctorOptions extends ReadOptions {
  pluginVersion: string;
  supported: Supported;
  /** Environment for the non-interactive `command -v mvnd` check (default `process.env`). */
  env?: NodeJS.ProcessEnv;
  /** Is `rel` tracked by git in `root`? (default: `git ls-files --error-unmatch`). */
  isTracked?: (root: string, rel: string) => boolean;
}

function gitTracked(root: string, rel: string): boolean {
  return spawnSync("git", ["ls-files", "--error-unmatch", "--", rel], { cwd: root, stdio: "ignore" }).status === 0;
}

function mvndOnPath(env: NodeJS.ProcessEnv): boolean {
  return spawnSync("/bin/sh", ["-c", "command -v mvnd"], { env, stdio: "ignore" }).status === 0;
}

/** Run every check for the project root `root`. Never writes. */
export function runDoctor(root: string, opts: DoctorOptions): Check[] {
  const fs: Fs = opts.fs ?? realFs;
  const checks: Check[] = [];
  const add = (name: string, status: CheckStatus, reason: string, fix?: string): void => {
    checks.push(fix && (status === "warn" || status === "fail") ? { name, status, reason, fix } : { name, status, reason });
  };

  const { state, problems } = readOverlayState(root, opts);
  for (const p of problems) add(`file ${p.file}`, "fail", `${p.file} ${p.problem}`, `fix or remove ${p.file}, then rerun /judo-doctor`);

  const lockBased = ["lock tracking", "drift", "overlay updates", "plugin version"];
  if (!state) {
    add("adoption", "skipped", "a project file cannot be read");
    for (const n of lockBased) add(n, "skipped", "a project file cannot be read");
  } else if (!state.lock) {
    add("adoption", "fail", `${LOCK_FILE} does not exist: the project is not adopted`, "/judo-init");
    for (const n of lockBased) add(n, "skipped", "not adopted (no overlay lock)");
  } else {
    add("adoption", "ok", `adopted with plugin ${state.lock.pluginVersion}`);
    const tracked = (opts.isTracked ?? gitTracked)(root, LOCK_FILE);
    if (tracked) add("lock tracking", "ok", `${LOCK_FILE} is tracked by git`);
    else add("lock tracking", "warn", `${LOCK_FILE} is not tracked by git (worktrees and ./judo.sh prune lose it)`, `git add .pi && git commit`);

    const plan = planOverlay(state, opts.pluginVersion);
    const drift = plan.filter((i) => i.action === "create" || i.action === "conflict" || i.action === "orphan");
    if (drift.length) {
      add("drift", "warn", drift.map((i) => `${i.file} ${i.keyPath} (${i.action}: ${i.reason})`).join("; "), "/judo-init");
    } else add("drift", "ok", "every owned entry matches the lock");

    const entries = overlayEntries(state.facts);
    const updates = state.lock.records.filter((r) => {
      const e = entries.find((x) => x.file === r.file && x.keyPath === r.keyPath && x.skipReason === null);
      return e !== undefined && valueHash(e.keyPath, e.value) !== r.overlayHash;
    });
    if (updates.length) {
      add("overlay updates", "warn", `update available for ${updates.map((r) => `${r.file} ${r.keyPath}`).join(", ")}`, "/judo-init");
    } else add("overlay updates", "ok", "no overlay update available");

    if (compareSemver(opts.pluginVersion, state.lock.pluginVersion) < 0) {
      add("plugin version", "warn", `installed ${opts.pluginVersion} is older than ${state.lock.pluginVersion} in the lock`, UPDATE_COMMAND);
    } else add("plugin version", "ok", `installed ${opts.pluginVersion}, lock ${state.lock.pluginVersion}`);
  }

  let props: Record<string, string> = {};
  try {
    props = readProperties(root, fs);
  } catch (e) {
    add(`file ${PROPERTIES_FILE}`, "fail", `${PROPERTIES_FILE} cannot be read: ${(e as Error).message}`, `restore ${PROPERTIES_FILE}`);
  }
  const compat = (name: string, key: string, min: string): void => {
    const v = props[key];
    const cmp = compareJudoVersion(v, min);
    if (cmp === "unknown") add(name, "warn", `unknown version (${key}=${v ?? "missing"})`, "./judo.sh update");
    else if (cmp === "lower") add(name, "warn", `${v} is older than the supported minimum ${min}`, "./judo.sh update");
    else add(name, "ok", `${v} (minimum ${min})`);
  };
  compat("template compatibility", TEMPLATE_KEY, opts.supported.template);
  compat("judo-cli compatibility", CLI_KEY, opts.supported.judoCli);

  const jar = judoCliStatus(root, fs);
  if (jar.present) add("judo-cli", "ok", jar.text);
  else add("judo-cli", "warn", "target/judo-cli.jar is missing", jar.fix);

  if (fs.existsSync(path.join(root, "mvnw"))) add("Maven availability", "ok", "the project has mvnw");
  else if (mvndOnPath(opts.env ?? process.env)) add("Maven availability", "ok", "mvnd is on the non-interactive PATH");
  else add("Maven availability", "warn", "the project has no mvnw and `command -v mvnd` fails in a non-interactive shell", "install mvnd or add mvnw");

  if (state) {
    const kb = state.files[KB_FILE].json;
    const sources = kb && Array.isArray(kb.sources) ? kb.sources : [];
    if (sources.some(isBlueprintSource)) add("KB wiring", "ok", "judo-blueprint is a project KB source");
    else add("KB wiring", "fail", `${KB_FILE} has no judo-blueprint source`, "/judo-init");
  } else add("KB wiring", "skipped", "a project file cannot be read");

  const legacy = hasLegacy(root, fs);
  if (legacy.length) add("legacy", "warn", `legacy Claude Code files present: ${legacy.join(", ")}`, "/judo-init");
  else add("legacy", "ok", "no legacy Claude Code files");

  return checks;
}

export function formatDoctor(root: string, checks: Check[]): string {
  const lines = [`/judo-doctor — JUDO project at ${root}`];
  for (const c of checks) lines.push(`- [${c.status}] ${c.name}: ${c.reason}${c.fix ? ` — fix: ${c.fix}` : ""}`);
  return lines.join("\n");
}

/** `/judo-doctor` entry: find the project root from `cwd` and report. */
export function runJudoDoctor(cwd: string, opts: DoctorOptions): string {
  const fs = opts.fs ?? realFs;
  const root = findProjectRoot(cwd, fs);
  if (!root) return `/judo-doctor: not a JUDO application project (missing ${missingMarker(cwd, fs)}).`;
  return formatDoctor(root, runDoctor(root, opts));
}
