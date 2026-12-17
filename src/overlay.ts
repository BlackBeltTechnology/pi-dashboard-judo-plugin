/**
 * The JUDO project overlay: key-level ownership of entries in project files, the D4 plan
 * table (`planOverlay`, pure) and the guarded writer (`applyOverlay`).
 *
 * Owned entries: `.pi/settings.json` `worktreeInit`; `.pi/openspec-pipeline.json` `verify.build`,
 * `verify.test`, `tests.levels.java-unit`, `tests.levels.integration`; and the judo-blueprint
 * entry of `.pi/dashboard/knowledge_base.json` `sources`. The lock `.pi/judo/overlay.lock.json`
 * is the only file owned entirely.
 */
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { type Fs, LOCK_FILE, realFs } from "./detect.ts";
import { compareSemver } from "./version.ts";

export const SETTINGS_FILE = ".pi/settings.json";
export const PIPELINE_FILE = ".pi/openspec-pipeline.json";
export const KB_FILE = ".pi/dashboard/knowledge_base.json";
export const APPLY_LOCK = ".pi/judo/.apply.lock";
export const APPLY_LOCK_STALE_MS = 10 * 60 * 1000;
export const BLUEPRINT_REF = "git@github.com:BlackBeltTechnology/judo-blueprint.git";
export const BLUEPRINT_KEY = "sources[judo-blueprint]";
export const UPDATE_COMMAND = "pi update npm:@blackbelt-technology/pi-dashboard-judo-plugin";
export const WORKTREE_MARKER = "target/.judo-worktree-init-ok";

export type TargetFile = typeof SETTINGS_FILE | typeof PIPELINE_FILE | typeof KB_FILE;
type Json = Record<string, unknown>;

export interface LockRecord {
  file: string;
  keyPath: string;
  state: "managed" | "kept";
  fileHash: string | null;
  overlayHash: string;
}

export interface OverlayLock {
  pluginVersion: string;
  records: LockRecord[];
}

export interface ProjectFacts {
  mvn: "./mvnw" | "mvnd";
  hasPipeline: boolean;
  hasIntegration: boolean;
  /** Root of the main checkout when the project root is not it (worktreeInit is skipped); else null. */
  notMainRoot: string | null;
}

export interface EntryDef {
  file: TargetFile;
  keyPath: string;
  value: unknown;
  /** `null` when the entry applies, else the reason it is skipped. */
  skipReason: string | null;
}

export interface FileState {
  exists: boolean;
  json: Json | null;
  text: string | null;
}

export interface OverlayState {
  root: string;
  files: Record<TargetFile, FileState>;
  lock: OverlayLock | null;
  lockText: string | null;
  facts: ProjectFacts;
  global: { sources: Json[]; problem: string | null };
}

export interface FileProblem {
  file: string;
  problem: string;
}

// ---------------------------------------------------------------- values and hashing

export function buildFlags(): string {
  return "-q package -DskipTests -DskipDocker -DskipSchemaDocker -DkarafOfflineZip=false";
}

export function worktreeInitValue(mvn: string): Json {
  return {
    gate: `test ! -f ${WORKTREE_MARKER}`,
    run: {
      type: "script",
      command:
        "mkdir -p target; [ -f target/judo-cli.jar ] || cp \"$(git worktree list --porcelain | sed -n '1s/^worktree //p')/target/judo-cli.jar\" target/ 2>/dev/null; " +
        `${mvn} ${buildFlags()} && touch ${WORKTREE_MARKER}`,
    },
  };
}

export function blueprintSource(): Json {
  return { kind: "git", ref: BLUEPRINT_REF, priority: 0, refresh: "manual" };
}

export function overlayEntries(f: ProjectFacts): EntryDef[] {
  const noPipeline = f.hasPipeline
    ? null
    : `${PIPELINE_FILE} does not exist; run the setup-openspec-pipeline skill, then rerun /judo-init`;
  return [
    {
      file: SETTINGS_FILE,
      keyPath: "worktreeInit",
      value: worktreeInitValue(f.mvn),
      skipReason: f.notMainRoot
        ? `the dashboard reads worktreeInit only from the main checkout's root (${f.notMainRoot}), not from this nested project`
        : null,
    },
    { file: PIPELINE_FILE, keyPath: "verify.build", value: `${f.mvn} ${buildFlags()}`, skipReason: noPipeline },
    { file: PIPELINE_FILE, keyPath: "verify.test", value: `${f.mvn} test`, skipReason: noPipeline },
    {
      file: PIPELINE_FILE,
      keyPath: "tests.levels.java-unit",
      value: {
        glob: "application/**/src/test/java/**/*Test.java",
        cmd: `${f.mvn} test -DskipIntegrationTests=true`,
        needsHarness: false,
        category: "L1",
      },
      skipReason: noPipeline,
    },
    {
      file: PIPELINE_FILE,
      keyPath: "tests.levels.integration",
      value: {
        glob: "application/integration-test/src/test/java/**/*IntegrationTest.java",
        cmd: `${f.mvn} test -pl application/integration-test -am`,
        needsHarness: false,
        category: "L2",
      },
      skipReason:
        noPipeline ?? (f.hasIntegration ? null : "application/integration-test/pom.xml does not exist"),
    },
    { file: KB_FILE, keyPath: BLUEPRINT_KEY, value: blueprintSource(), skipReason: null },
  ];
}

/** Normalize a git repository URL: SSH / HTTPS / `git:` / `.git` forms compare equal. */
export function normalizeGitRef(ref: string): string {
  let r = ref.trim().replace(/^git:(?!\/\/)/, "");
  r = r.replace(/^git@([^:]+):/, "$1/");
  r = r.replace(/^(?:ssh|https?|git):\/\/(?:[^@/]+@)?/, "");
  r = r.replace(/\/+$/, "").replace(/\.git$/, "");
  return r.toLowerCase();
}

export function isBlueprintSource(s: unknown): boolean {
  if (!s || typeof s !== "object") return false;
  const src = s as Json;
  if (typeof src.ref !== "string") return false;
  if (src.kind !== undefined && src.kind !== "git") return false;
  return normalizeGitRef(src.ref) === "github.com/blackbelttechnology/judo-blueprint";
}

export function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const o = value as Json;
  return `{${Object.keys(o)
    .sort()
    .filter((k) => o[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
    .join(",")}}`;
}

/** SHA-256 of a value's canonical JSON (KB refs normalized); `null` for an absent value. */
export function valueHash(keyPath: string, value: unknown): string | null {
  if (value === undefined) return null;
  let v = value;
  if (keyPath === BLUEPRINT_KEY && v && typeof v === "object" && typeof (v as Json).ref === "string") {
    v = { ...(v as Json), ref: normalizeGitRef((v as Json).ref as string) };
  }
  return createHash("sha256").update(canonical(v)).digest("hex");
}

// ---------------------------------------------------------------- reading state

function isObject(v: unknown): v is Json {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function getPath(obj: Json | null, keyPath: string): unknown {
  if (!obj) return undefined;
  if (keyPath === BLUEPRINT_KEY) {
    return Array.isArray(obj.sources) ? obj.sources.find(isBlueprintSource) : undefined;
  }
  let cur: unknown = obj;
  for (const part of keyPath.split(".")) {
    if (!isObject(cur)) return undefined;
    cur = cur[part];
  }
  return cur;
}

function setPath(obj: Json, keyPath: string, value: unknown): void {
  const parts = keyPath.split(".");
  let cur = obj;
  for (const part of parts.slice(0, -1)) {
    if (!isObject(cur[part])) cur[part] = {};
    cur = cur[part] as Json;
  }
  cur[parts[parts.length - 1]] = value;
}

function deletePath(obj: Json, keyPath: string): void {
  const parts = keyPath.split(".");
  let cur: unknown = obj;
  for (const part of parts.slice(0, -1)) {
    if (!isObject(cur)) return;
    cur = cur[part];
  }
  if (isObject(cur)) delete cur[parts[parts.length - 1]];
}

function typeProblem(file: TargetFile, json: Json): string | null {
  if (file === PIPELINE_FILE) {
    if ("verify" in json && !isObject(json.verify)) return "wrong type at `verify` (expected an object)";
    if ("tests" in json) {
      if (!isObject(json.tests)) return "wrong type at `tests` (expected an object)";
      if ("levels" in json.tests && !isObject(json.tests.levels)) return "wrong type at `tests.levels` (expected an object)";
    }
  }
  if (file === KB_FILE) {
    if ("sources" in json && !Array.isArray(json.sources)) return "wrong type at `sources` (expected an array)";
    if ("roots" in json && !Array.isArray(json.roots)) return "wrong type at `roots` (expected an array)";
  }
  if (file === SETTINGS_FILE && "worktreeInit" in json && json.worktreeInit === null) return null;
  return null;
}

function readJsonFile(abs: string, rel: string, fs: Fs, problems: FileProblem[]): { exists: boolean; json: Json | null; text: string | null } {
  let st;
  try {
    st = fs.lstatSync(abs);
  } catch {
    return { exists: false, json: null, text: null };
  }
  if (st.isSymbolicLink()) {
    problems.push({ file: rel, problem: "is a symbolic link; the plugin does not write through links" });
    return { exists: true, json: null, text: null };
  }
  const text = fs.readFileSync(abs, "utf8") as string;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    problems.push({ file: rel, problem: "is invalid JSON" });
    return { exists: true, json: null, text };
  }
  if (!isObject(parsed)) {
    problems.push({ file: rel, problem: "is not a JSON object" });
    return { exists: true, json: null, text };
  }
  return { exists: true, json: parsed, text };
}

/** Root of the main checkout of the git repository containing `root`, or `null` (not git). */
export function mainCheckoutRoot(root: string): string | null {
  const r = spawnSync("git", ["worktree", "list", "--porcelain"], { cwd: root, encoding: "utf8" });
  if (r.status !== 0) return null;
  const first = /^worktree (.+)$/m.exec(r.stdout);
  return first ? first[1].trim() : null;
}

export interface ReadOptions {
  fs?: Fs;
  /** Global KB config; default `~/.pi/dashboard/knowledge_base.json`. */
  globalKbPath?: string;
  /** Override for the main checkout lookup (tests). */
  mainCheckout?: (root: string) => string | null;
}

export function defaultGlobalKbPath(): string {
  return path.join(os.homedir(), ".pi", "dashboard", "knowledge_base.json");
}

export function readOverlayState(root: string, opts: ReadOptions = {}): { state: OverlayState | null; problems: FileProblem[] } {
  const fs = opts.fs ?? realFs;
  const problems: FileProblem[] = [];
  const files = {} as Record<TargetFile, FileState>;
  for (const rel of [SETTINGS_FILE, PIPELINE_FILE, KB_FILE] as TargetFile[]) {
    const f = readJsonFile(path.join(root, rel), rel, fs, problems);
    if (f.json) {
      const tp = typeProblem(rel, f.json);
      if (tp) problems.push({ file: rel, problem: tp });
    }
    files[rel] = f;
  }
  const lockFile = readJsonFile(path.join(root, LOCK_FILE), LOCK_FILE, fs, problems);
  let lock: OverlayLock | null = null;
  if (lockFile.json) {
    const j = lockFile.json;
    if (typeof j.pluginVersion !== "string" || !Array.isArray(j.records)) {
      problems.push({ file: LOCK_FILE, problem: "is not a valid overlay lock (pluginVersion / records)" });
    } else {
      lock = { pluginVersion: j.pluginVersion, records: (j.records as LockRecord[]).filter((r) => isObject(r) && typeof r.keyPath === "string") };
    }
  }

  const global: OverlayState["global"] = { sources: [], problem: null };
  const gp = opts.globalKbPath ?? defaultGlobalKbPath();
  const gProblems: FileProblem[] = [];
  const g = readJsonFile(gp, gp, fs, gProblems);
  if (gProblems.length) global.problem = `${gp} ${gProblems[0].problem}`;
  else if (g.json) {
    if (g.json.sources !== undefined && !Array.isArray(g.json.sources)) global.problem = `${gp} has a non-array \`sources\``;
    else global.sources = ((g.json.sources as unknown[]) ?? []).filter(isObject);
  }

  const main = (opts.mainCheckout ?? mainCheckoutRoot)(root);
  let notMainRoot: string | null = null;
  if (main !== null) {
    const real = (p: string): string => {
      try {
        return fs.realpathSync(p) as string;
      } catch {
        return path.resolve(p);
      }
    };
    if (real(main) !== real(root)) notMainRoot = main;
  }
  const facts: ProjectFacts = {
    mvn: fs.existsSync(path.join(root, "mvnw")) ? "./mvnw" : "mvnd",
    hasPipeline: files[PIPELINE_FILE].exists,
    hasIntegration: fs.existsSync(path.join(root, "application", "integration-test", "pom.xml")),
    notMainRoot,
  };
  if (problems.length) return { state: null, problems };
  return { state: { root, files, lock, lockText: lockFile.text, facts, global }, problems };
}

// ---------------------------------------------------------------- planning (D4)

export type PlanAction = "skip" | "orphan" | "kept" | "managed" | "create" | "update" | "conflict";

export interface PlanItem {
  file: string;
  keyPath: string;
  action: PlanAction;
  reason: string;
  current: unknown;
  overlay: unknown;
  record: LockRecord | null;
}

/** Plan every owned entry per the design D4 table, evaluated top to bottom. */
export function planOverlay(state: OverlayState, _pluginVersion?: string): PlanItem[] {
  const entries = overlayEntries(state.facts);
  const records = state.lock?.records ?? [];
  const recordOf = (file: string, keyPath: string): LockRecord | null =>
    records.find((r) => r.file === file && r.keyPath === keyPath) ?? null;
  const items: PlanItem[] = [];

  for (const e of entries) {
    const record = recordOf(e.file, e.keyPath);
    const current = getPath(state.files[e.file].json, e.keyPath);
    const base = { file: e.file, keyPath: e.keyPath, current, overlay: e.value, record };
    const curHash = valueHash(e.keyPath, current);
    const ovHash = valueHash(e.keyPath, e.value);

    if (e.skipReason && !record) items.push({ ...base, action: "skip", reason: e.skipReason });
    else if (record && e.skipReason) items.push({ ...base, action: "orphan", reason: e.skipReason });
    else if (record?.state === "kept" && curHash === record.fileHash && ovHash === record.overlayHash) {
      items.push({ ...base, action: "kept", reason: "kept by project" });
    } else if (record?.state === "kept") {
      items.push({
        ...base,
        action: "conflict",
        reason: curHash === record.fileHash ? "kept by project; the overlay value changed" : "kept by project; the value changed since",
      });
    } else if (curHash === ovHash) items.push({ ...base, action: "managed", reason: "equals the overlay value" });
    else if (current === undefined && !record) items.push({ ...base, action: "create", reason: "missing" });
    else if (current === undefined) items.push({ ...base, action: "conflict", reason: "deleted by project" });
    else if (!record) items.push({ ...base, action: "conflict", reason: "edited by project (no lock record)" });
    else if (curHash === record.fileHash && record.fileHash === record.overlayHash && ovHash !== record.overlayHash) {
      items.push({ ...base, action: "update", reason: "new overlay value" });
    } else items.push({ ...base, action: "conflict", reason: "edited by project" });
  }

  for (const r of records) {
    if (entries.some((e) => e.file === r.file && e.keyPath === r.keyPath)) continue;
    const fileState = state.files[r.file as TargetFile];
    items.push({
      file: r.file,
      keyPath: r.keyPath,
      action: "orphan",
      reason: "no longer part of the overlay",
      current: getPath(fileState?.json ?? null, r.keyPath),
      overlay: undefined,
      record: r,
    });
  }
  return items;
}

// ---------------------------------------------------------------- applying

export interface GlobalSourceOffer {
  kind: string;
  ref: string;
  local: boolean;
}

/** Questions `applyOverlay` may ask. `undefined` means "no answer" (headless). */
export interface Asker {
  olderPlugin?(lockVersion: string, installed: string): Promise<boolean | undefined>;
  conflict?(item: PlanItem): Promise<"keep" | "replace" | undefined>;
  removeOrphan?(item: PlanItem): Promise<boolean | undefined>;
  copyGlobalSources?(sources: GlobalSourceOffer[]): Promise<boolean | undefined>;
}

export type EntryStatus = "created" | "updated" | "unchanged" | "kept" | "skipped" | "orphaned" | "unresolved";

export interface EntryReport {
  file: string;
  keyPath: string;
  status: EntryStatus;
  reason: string;
}

export interface ApplyOptions extends ReadOptions {
  pluginVersion: string;
  ask?: Asker;
  now?: () => number;
}

export interface ApplyResult {
  ok: boolean;
  problems: FileProblem[];
  message: string | null;
  entries: EntryReport[];
  written: string[];
  warnings: string[];
  /** Global KB source refs not copied into the project (hidden for this project). */
  hiddenSources: string[];
  upToDate: boolean;
}

function fail(message: string, problems: FileProblem[] = []): ApplyResult {
  return { ok: false, problems, message, entries: [], written: [], warnings: [], hiddenSources: [], upToDate: false };
}

function isLocalSource(s: Json): boolean {
  const ref = typeof s.ref === "string" ? s.ref : "";
  if (s.kind === "filesystem") return true;
  if (s.kind === "git" || s.kind === "npm" || s.kind === "https") return false;
  return !/^(git@|git:|ssh:|https?:|npm:|github\.com\/)/.test(ref);
}

function writeAtomic(fs: Fs, abs: string, text: string): void {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const tmp = path.join(path.dirname(abs), `.${path.basename(abs)}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`);
  try {
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, abs);
  } catch (e) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* temp already gone */
    }
    throw e;
  }
}

function acquireApplyLock(root: string, fs: Fs, now: number): boolean {
  const abs = path.join(root, APPLY_LOCK);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.closeSync(fs.openSync(abs, "wx"));
      return true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      const age = now - fs.statSync(abs).mtimeMs;
      if (age < APPLY_LOCK_STALE_MS) return false;
      fs.unlinkSync(abs);
    }
  }
  return false;
}

function serialize(json: unknown): string {
  return `${JSON.stringify(json, null, 2)}\n`;
}

/** Apply the overlay to a project: parse all, ask, write each changed file atomically, lock last. */
export async function applyOverlay(root: string, opts: ApplyOptions): Promise<ApplyResult> {
  const fs = opts.fs ?? realFs;
  const ask = opts.ask ?? {};
  const now = opts.now ?? Date.now;
  const { state, problems } = readOverlayState(root, opts);
  if (!state) {
    return fail(`Nothing was written: ${problems.map((p) => `${p.file} ${p.problem}`).join("; ")}`, problems);
  }

  if (state.lock && compareSemver(opts.pluginVersion, state.lock.pluginVersion) < 0) {
    const ok = ask.olderPlugin ? await ask.olderPlugin(state.lock.pluginVersion, opts.pluginVersion) : undefined;
    if (ok !== true) {
      return fail(
        `A newer plugin (${state.lock.pluginVersion}) wrote this overlay; the installed plugin is ${opts.pluginVersion}. ` +
          `Nothing was written. Update with \`${UPDATE_COMMAND}\`.`,
      );
    }
  }

  const lockAbs = path.join(root, APPLY_LOCK);
  if (fs.existsSync(lockAbs) && now() - fs.statSync(lockAbs).mtimeMs < APPLY_LOCK_STALE_MS) {
    return fail("Another /judo-init apply is running in this project (.pi/judo/.apply.lock); nothing was written.");
  }

  const plan = planOverlay(state, opts.pluginVersion);
  const docs: Record<TargetFile, Json | null> = {
    [SETTINGS_FILE]: state.files[SETTINGS_FILE].json ? structuredClone(state.files[SETTINGS_FILE].json) : null,
    [PIPELINE_FILE]: state.files[PIPELINE_FILE].json ? structuredClone(state.files[PIPELINE_FILE].json) : null,
    [KB_FILE]: state.files[KB_FILE].json ? structuredClone(state.files[KB_FILE].json) : null,
  };
  const records: LockRecord[] = [];
  const entries: EntryReport[] = [];
  const warnings: string[] = [];
  let hiddenSources: string[] = [];
  let unresolved = false;

  const doc = (file: TargetFile): Json => {
    docs[file] ??= {};
    return docs[file] as Json;
  };
  const managed = (item: PlanItem, value: unknown): LockRecord => ({
    file: item.file,
    keyPath: item.keyPath,
    state: "managed",
    fileHash: valueHash(item.keyPath, value),
    overlayHash: valueHash(item.keyPath, item.overlay) as string,
  });

  const writeKbEntry = async (item: PlanItem): Promise<void> => {
    const kb = doc(KB_FILE);
    const sources = Array.isArray(kb.sources) ? (kb.sources as Json[]) : [];
    const idx = sources.findIndex(isBlueprintSource);
    const value = item.overlay as Json;
    if (idx >= 0) {
      sources[idx] = { ...value, ref: sources[idx].ref };
      kb.sources = sources;
      return;
    }
    if (sources.length > 0) {
      sources.push(value);
      kb.sources = sources;
      return;
    }
    // This apply creates the project `sources` list.
    const list: Json[] = [];
    const roots = Array.isArray(kb.roots) ? kb.roots : [];
    if (roots.length === 0) list.push({ kind: "filesystem", ref: "." });
    if (state.global.problem) {
      warnings.push(`Global KB config ignored: ${state.global.problem}; no global sources were offered.`);
    } else {
      const offer = state.global.sources.filter(
        (s) => !isBlueprintSource(s) && !(s.ref === "." && (s.kind === undefined || s.kind === "filesystem")),
      );
      if (offer.length) {
        const answer = ask.copyGlobalSources
          ? await ask.copyGlobalSources(offer.map((s) => ({ kind: String(s.kind ?? ""), ref: String(s.ref ?? ""), local: isLocalSource(s) })))
          : undefined;
        if (answer === true) list.push(...offer.map((s) => structuredClone(s)));
        else hiddenSources = offer.map((s) => String(s.ref ?? ""));
      }
    }
    list.push(value);
    kb.sources = list;
  };

  const setValue = async (item: PlanItem): Promise<void> => {
    if (item.keyPath === BLUEPRINT_KEY) await writeKbEntry(item);
    else setPath(doc(item.file as TargetFile), item.keyPath, item.overlay);
  };
  const removeValue = (item: PlanItem): void => {
    const d = docs[item.file as TargetFile];
    if (!d) return;
    if (item.keyPath === BLUEPRINT_KEY) {
      if (Array.isArray(d.sources)) d.sources = (d.sources as unknown[]).filter((s) => !isBlueprintSource(s));
    } else deletePath(d, item.keyPath);
  };

  for (const item of plan) {
    const rep = (status: EntryStatus, reason: string): void => {
      entries.push({ file: item.file, keyPath: item.keyPath, status, reason });
    };
    switch (item.action) {
      case "skip":
        rep("skipped", item.reason);
        break;
      case "orphan": {
        if (item.current !== undefined) {
          const answer = ask.removeOrphan ? await ask.removeOrphan(item) : undefined;
          if (answer === true) {
            removeValue(item);
            rep("orphaned", `${item.reason}; value removed`);
          } else rep("orphaned", `${item.reason}; value kept, no longer managed`);
        } else rep("orphaned", `${item.reason}; record dropped`);
        break;
      }
      case "kept":
        records.push(item.record as LockRecord);
        rep("kept", item.reason);
        break;
      case "managed":
        records.push(managed(item, item.current));
        rep("unchanged", item.reason);
        break;
      case "create":
        await setValue(item);
        records.push(managed(item, item.overlay));
        rep("created", item.reason);
        break;
      case "update":
        await setValue(item);
        records.push(managed(item, item.overlay));
        rep("updated", item.reason);
        break;
      case "conflict": {
        const answer = ask.conflict ? await ask.conflict(item) : undefined;
        if (answer === "replace") {
          await setValue(item);
          records.push(managed(item, item.overlay));
          rep(item.current === undefined ? "created" : "updated", `${item.reason}; replaced with the overlay value`);
        } else if (answer === "keep") {
          records.push({
            file: item.file,
            keyPath: item.keyPath,
            state: "kept",
            fileHash: valueHash(item.keyPath, item.current),
            overlayHash: valueHash(item.keyPath, item.overlay) as string,
          });
          rep("kept", `${item.reason}; kept by project`);
        } else {
          if (item.record) records.push(item.record);
          unresolved = true;
          rep("unresolved", `unresolved: ${item.reason}`);
        }
        break;
      }
    }
  }

  // Which files change?
  const changes: { rel: string; text: string }[] = [];
  for (const rel of [SETTINGS_FILE, PIPELINE_FILE, KB_FILE] as TargetFile[]) {
    const d = docs[rel];
    if (!d) continue;
    const text = serialize(d);
    const before = state.files[rel];
    if (before.exists && before.json && canonical(before.json) === canonical(d)) continue;
    if (!before.exists && Object.keys(d).length === 0) continue;
    if (before.text === text) continue;
    changes.push({ rel, text });
  }
  records.sort((a, b) => (a.file === b.file ? a.keyPath.localeCompare(b.keyPath) : a.file.localeCompare(b.file)));
  const lockText = serialize({ pluginVersion: opts.pluginVersion, records });
  const lockChanged = state.lockText !== lockText;

  const written: string[] = [];
  if (changes.length || lockChanged) {
    if (!acquireApplyLock(root, fs, now())) {
      return fail("Another /judo-init apply is running in this project (.pi/judo/.apply.lock); nothing was written.");
    }
    try {
      for (const c of changes) {
        writeAtomic(fs, path.join(root, c.rel), c.text);
        written.push(c.rel);
      }
      writeAtomic(fs, path.join(root, LOCK_FILE), lockText);
      written.push(LOCK_FILE);
    } catch (e) {
      const done = written.length ? ` Already written: ${written.join(", ")}.` : "";
      return {
        ...fail(`Writing failed: ${(e as Error).message}. The overlay lock was not written; rerun /judo-init.${done}`),
        written,
      };
    } finally {
      try {
        fs.unlinkSync(lockAbs);
      } catch {
        /* already removed */
      }
    }
  }

  const upToDate = written.length === 0 && !unresolved && entries.every((e) => e.status !== "orphaned");
  return {
    ok: true,
    problems: [],
    message: upToDate ? "up to date" : null,
    entries,
    written,
    warnings,
    hiddenSources,
    upToDate,
  };
}
