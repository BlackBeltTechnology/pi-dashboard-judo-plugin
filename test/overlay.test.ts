import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { realFs } from "../src/detect.ts";
import {
  type Asker,
  applyOverlay,
  BLUEPRINT_KEY,
  blueprintSource,
  KB_FILE,
  type LockRecord,
  overlayEntries,
  type PlanItem,
  PIPELINE_FILE,
  planOverlay,
  readOverlayState,
  SETTINGS_FILE,
  valueHash,
  worktreeInitValue,
} from "../src/overlay.ts";
import { BASE_PIPELINE, gitInit, makeProject, noGlobal, readJson, snapshot, tmpDir, write, writeJson } from "./helpers.ts";

const V = "0.1.0";
const LOCK = ".pi/judo/overlay.lock.json";

async function apply(root: string, ask: Asker = {}, extra: Record<string, unknown> = {}) {
  return applyOverlay(root, { pluginVersion: V, ask, globalKbPath: noGlobal(), ...extra });
}
function state(root: string) {
  const s = readOverlayState(root, { globalKbPath: noGlobal() }).state;
  if (!s) throw new Error("unreadable");
  return s;
}
function planOf(root: string, keyPath: string) {
  return planOverlay(state(root)).find((i) => i.keyPath === keyPath);
}
const keep: Asker = { conflict: async () => "keep" };
const replace: Asker = { conflict: async () => "replace" };

describe("E30 Maven command selection", () => {
  it("uses ./mvnw with a wrapper and mvnd without", () => {
    const withW = makeProject({ mvnw: true, pipeline: BASE_PIPELINE });
    const without = makeProject({ pipeline: BASE_PIPELINE });
    const cmds = (root: string) =>
      overlayEntries(state(root).facts)
        .filter((e) => e.file === PIPELINE_FILE)
        .map((e) => (typeof e.value === "string" ? e.value : (e.value as { cmd: string }).cmd));
    for (const c of cmds(withW)) expect(c.startsWith("./mvnw ")).toBe(true);
    for (const c of cmds(without)) expect(c.startsWith("mvnd ")).toBe(true);
    expect(JSON.stringify(overlayEntries(state(without).facts)[0].value)).toContain("mvnd -q package");
  });
});

describe("E31 fresh project", () => {
  it("writes settings, pipeline keys, KB sources and a managed lock", async () => {
    const root = makeProject({ mvnw: true, pipeline: BASE_PIPELINE });
    const r = await apply(root);
    expect(r.ok).toBe(true);
    expect(readJson(root, SETTINGS_FILE)).toEqual({
      worktreeInit: {
        gate: "test ! -f target/.judo-worktree-init-ok",
        run: {
          type: "script",
          command:
            "mkdir -p target; [ -f target/judo-cli.jar ] || cp \"$(git worktree list --porcelain | sed -n '1s/^worktree //p')/target/judo-cli.jar\" target/ 2>/dev/null; ./mvnw -q package -DskipTests -DskipDocker -DskipSchemaDocker -DkarafOfflineZip=false && touch target/.judo-worktree-init-ok",
        },
      },
    });
    const p = readJson(root, PIPELINE_FILE);
    expect(p.verify).toEqual({
      build: "./mvnw -q package -DskipTests -DskipDocker -DskipSchemaDocker -DkarafOfflineZip=false",
      test: "./mvnw test",
    });
    expect(p.tests.levels["java-unit"]).toEqual({
      glob: "application/**/src/test/java/**/*Test.java",
      cmd: "./mvnw test -DskipIntegrationTests=true",
      needsHarness: false,
      category: "L1",
    });
    expect(readJson(root, KB_FILE).sources).toEqual([{ kind: "filesystem", ref: "." }, blueprintSource()]);
    const lock = readJson(root, LOCK);
    expect(lock.pluginVersion).toBe("0.1.0");
    expect(lock.records.map((r: LockRecord) => r.keyPath).sort()).toEqual(
      [BLUEPRINT_KEY, "tests.levels.java-unit", "verify.build", "verify.test", "worktreeInit"].sort(),
    );
    for (const rec of lock.records as LockRecord[]) expect(rec.state).toBe("managed");
    const kbRecords = (lock.records as LockRecord[]).filter((r) => r.file === KB_FILE);
    expect(kbRecords).toHaveLength(1);
  });
});

describe("E32 integration test level", () => {
  it("is written only when application/integration-test/pom.xml exists", async () => {
    const withIt = makeProject({ mvnw: true, pipeline: BASE_PIPELINE, integration: true });
    await apply(withIt);
    expect(readJson(withIt, PIPELINE_FILE).tests.levels.integration.cmd).toBe("./mvnw test -pl application/integration-test -am");
    const without = makeProject({ mvnw: true, pipeline: BASE_PIPELINE });
    await apply(without);
    expect(readJson(without, PIPELINE_FILE).tests.levels.integration).toBeUndefined();
  });
});

describe("E33 pipeline file is never created", () => {
  it("skips the pipeline entries and names setup-openspec-pipeline", async () => {
    const root = makeProject();
    const r = await apply(root);
    expect(fs.existsSync(path.join(root, PIPELINE_FILE))).toBe(false);
    const skipped = r.entries.find((e) => e.keyPath === "verify.test");
    expect(skipped?.status).toBe("skipped");
    expect(skipped?.reason).toContain("setup-openspec-pipeline");
  });
});

describe("E34 nested project skips worktreeInit", () => {
  it("names the main checkout root", () => {
    const repo = tmpDir("judo-repo-");
    const shop = makeProject({ dir: path.join(repo, "apps/shop"), pipeline: BASE_PIPELINE });
    gitInit(repo);
    const item = planOf(shop, "worktreeInit");
    expect(item?.action).toBe("skip");
    expect(item?.reason).toContain("main checkout");
    expect(item?.reason).toContain(repo);
  });
});

describe("E35 merge preserves project content", () => {
  it("keeps other keys, their values and order", async () => {
    const root = makeProject({ mvnw: true });
    writeJson(root, PIPELINE_FILE, {
      version: 1,
      git: { baseBranch: "feature/x" },
      forge: { kind: "none" },
      tests: { levels: { "rust-unit": { glob: "rust/**", cmd: "cargo test", category: "L1" } } },
    });
    await apply(root);
    const p = readJson(root, PIPELINE_FILE);
    expect(p.git.baseBranch).toBe("feature/x");
    expect(p.forge.kind).toBe("none");
    expect(p.tests.levels["rust-unit"]).toEqual({ glob: "rust/**", cmd: "cargo test", category: "L1" });
    expect(Object.keys(p).slice(0, 4)).toEqual(["version", "git", "forge", "tests"]);
    expect(Object.keys(p.tests.levels)[0]).toBe("rust-unit");
  });
});

describe("E36 judo-blueprint URL matching and other sources", () => {
  it("adopts an HTTPS entry unchanged and records it managed", async () => {
    const root = makeProject({ mvnw: true });
    const https = { kind: "git", ref: "https://github.com/BlackBeltTechnology/judo-blueprint", priority: 0, refresh: "manual" };
    const sources = [{ kind: "filesystem", ref: "." }, { kind: "git", ref: "other-repo" }, https];
    writeJson(root, KB_FILE, { sources });
    await apply(root);
    expect(readJson(root, KB_FILE).sources).toEqual(sources);
    const rec = (readJson(root, LOCK).records as LockRecord[]).find((r) => r.keyPath === BLUEPRINT_KEY);
    expect(rec?.state).toBe("managed");
  });

  it("appends judo-blueprint after existing sources", async () => {
    const root = makeProject({ mvnw: true });
    writeJson(root, KB_FILE, { sources: [{ kind: "filesystem", ref: "." }, { kind: "git", ref: "other-repo" }], include: ["**/*.md"] });
    await apply(root);
    const kb = readJson(root, KB_FILE);
    expect(kb.sources).toEqual([{ kind: "filesystem", ref: "." }, { kind: "git", ref: "other-repo" }, blueprintSource()]);
    expect(kb.include).toEqual(["**/*.md"]);
  });
});

describe("KB sources are not shadowed", () => {
  it("E37 copies global sources on opt-in (deduplicated), then never asks again", async () => {
    const root = makeProject({ mvnw: true });
    const globalKb = path.join(tmpDir(), "knowledge_base.json");
    writeJson(path.dirname(globalKb), "knowledge_base.json", {
      sources: [
        { kind: "git", ref: "team-docs" },
        { kind: "filesystem", ref: "." },
        { kind: "git", ref: "git@github.com:BlackBeltTechnology/judo-blueprint.git" },
      ],
    });
    const copy = vi.fn(async () => true);
    await applyOverlay(root, { pluginVersion: V, globalKbPath: globalKb, ask: { copyGlobalSources: copy } });
    expect(readJson(root, KB_FILE).sources).toEqual([{ kind: "filesystem", ref: "." }, { kind: "git", ref: "team-docs" }, blueprintSource()]);
    const before = fs.readFileSync(path.join(root, KB_FILE), "utf8");
    const second = vi.fn(async () => true);
    await applyOverlay(root, { pluginVersion: V, globalKbPath: globalKb, ask: { copyGlobalSources: second } });
    expect(second).not.toHaveBeenCalled();
    expect(fs.readFileSync(path.join(root, KB_FILE), "utf8")).toBe(before);
  });

  it("E38 without an answer nothing is copied and the source is reported hidden", async () => {
    const root = makeProject({ mvnw: true });
    const dir = tmpDir();
    writeJson(dir, "knowledge_base.json", { sources: [{ kind: "git", ref: "team-docs" }] });
    const r = await applyOverlay(root, { pluginVersion: V, globalKbPath: path.join(dir, "knowledge_base.json") });
    expect(readJson(root, KB_FILE).sources).toEqual([{ kind: "filesystem", ref: "." }, blueprintSource()]);
    expect(r.hiddenSources).toEqual(["team-docs"]);
  });
});

describe("E39 D4 plan table, one fixture per row", () => {
  const vt = "verify.test";
  const lockWith = (root: string, records: LockRecord[]) => writeJson(root, LOCK, { pluginVersion: V, records });
  const rec = (keyPath: string, state: "managed" | "kept", file: unknown, overlay: unknown, f = PIPELINE_FILE): LockRecord => ({
    file: f,
    keyPath,
    state,
    fileHash: valueHash(keyPath, file),
    overlayHash: valueHash(keyPath, overlay) as string,
  });

  it("row 1: precondition fails, no record → skip", () => {
    expect(planOf(makeProject(), vt)?.action).toBe("skip");
  });
  it("row 2: record exists, precondition fails → orphan", () => {
    const root = makeProject({ pipeline: BASE_PIPELINE });
    lockWith(root, [rec("tests.levels.integration", "managed", { a: 1 }, { a: 1 })]);
    expect(planOf(root, "tests.levels.integration")?.action).toBe("orphan");
  });
  it("row 3: kept, unchanged value and overlay → kept", () => {
    const root = makeProject({ pipeline: { version: 1, verify: { test: "mvnd test && x" } } });
    lockWith(root, [rec(vt, "kept", "mvnd test && x", "mvnd test")]);
    expect(planOf(root, vt)?.action).toBe("kept");
  });
  it("row 4: kept, overlay changed → conflict", () => {
    const root = makeProject({ pipeline: { version: 1, verify: { test: "mvnd test && x" } } });
    lockWith(root, [rec(vt, "kept", "mvnd test && x", "mvn test")]);
    expect(planOf(root, vt)?.action).toBe("conflict");
  });
  it("row 5: value equals the overlay (no record) → managed", () => {
    const root = makeProject({ pipeline: { version: 1, verify: { test: "mvnd test" } } });
    expect(planOf(root, vt)?.action).toBe("managed");
  });
  it("row 6: absent, no record → create", () => {
    expect(planOf(makeProject({ pipeline: BASE_PIPELINE }), vt)?.action).toBe("create");
  });
  it("row 7: absent with a record → conflict (deleted by project)", () => {
    const root = makeProject({ pipeline: BASE_PIPELINE });
    lockWith(root, [rec(vt, "managed", "mvnd test", "mvnd test")]);
    const item = planOf(root, vt);
    expect(item?.action).toBe("conflict");
    expect(item?.reason).toContain("deleted");
  });
  it("row 8: no record, differs → conflict", () => {
    const root = makeProject({ pipeline: { version: 1, verify: { test: "mvn test" } } });
    expect(planOf(root, vt)?.action).toBe("conflict");
  });
  it("row 9: managed, unchanged, overlay changed → update", () => {
    const root = makeProject({ pipeline: { version: 1, verify: { test: "mvnd test -old" } } });
    lockWith(root, [rec(vt, "managed", "mvnd test -old", "mvnd test -old")]);
    expect(planOf(root, vt)?.action).toBe("update");
  });
  it("row 10: managed, edited by project → conflict", () => {
    const root = makeProject({ pipeline: { version: 1, verify: { test: "edited" } } });
    lockWith(root, [rec(vt, "managed", "mvnd test -old", "mvnd test -old")]);
    expect(planOf(root, vt)?.action).toBe("conflict");
  });
});

describe("kept entries", () => {
  it("E40 kept edit survives; asked again when the overlay changes; stays kept when equal", async () => {
    const root = makeProject({ pipeline: BASE_PIPELINE });
    await apply(root);
    const p = readJson(root, PIPELINE_FILE);
    p.verify.test = "mvnd test && extra";
    writeJson(root, PIPELINE_FILE, p);
    await apply(root, keep);
    const rec = () => (readJson(root, LOCK).records as LockRecord[]).find((r) => r.keyPath === "verify.test");
    expect(rec()?.state).toBe("kept");
    const ask2 = vi.fn(async () => "replace" as const);
    await apply(root, { conflict: ask2 });
    expect(ask2).not.toHaveBeenCalled();
    // A newer overlay value: simulate by adding mvnw (changes every <mvn>).
    write(root, "mvnw", "#!/bin/sh\n");
    const ask3 = vi.fn(async (_item: PlanItem) => "keep" as const);
    await apply(root, { conflict: ask3 });
    expect(ask3.mock.calls.some(([item]) => item.keyPath === "verify.test")).toBe(true);
    // The new overlay value now equals the kept value: the record stays kept.
    const p2 = readJson(root, PIPELINE_FILE);
    p2.verify.test = "./mvnw test";
    writeJson(root, PIPELINE_FILE, p2);
    const lock = readJson(root, LOCK);
    lock.records = (lock.records as LockRecord[]).map((r) =>
      r.keyPath === "verify.test" ? { ...r, fileHash: valueHash("verify.test", "./mvnw test"), overlayHash: valueHash("verify.test", "mvnd test") } : r,
    );
    writeJson(root, LOCK, lock);
    await apply(root, keep);
    expect(rec()?.state).toBe("kept");
  });

  it("E41 deleted worktreeInit kept as absent stays deleted", async () => {
    const root = makeProject({ pipeline: BASE_PIPELINE });
    await apply(root);
    writeJson(root, SETTINGS_FILE, {});
    await apply(root, keep);
    const rec = (readJson(root, LOCK).records as LockRecord[]).find((r) => r.keyPath === "worktreeInit");
    expect(rec).toMatchObject({ state: "kept", fileHash: null });
    const ask = vi.fn(async () => "replace" as const);
    await apply(root, { conflict: ask });
    expect(ask).not.toHaveBeenCalled();
    expect(readJson(root, SETTINGS_FILE).worktreeInit).toBeUndefined();
  });
});

describe("updates and equality", () => {
  it("E42 an unchanged managed value follows a new overlay value", async () => {
    const root = makeProject({ pipeline: BASE_PIPELINE });
    await apply(root);
    write(root, "mvnw", "#!/bin/sh\n");
    const r = await apply(root);
    expect(readJson(root, PIPELINE_FILE).verify.build).toBe("./mvnw -q package -DskipTests -DskipDocker -DskipSchemaDocker -DkarafOfflineZip=false");
    expect(r.entries.find((e) => e.keyPath === "verify.build")?.status).toBe("updated");
  });

  it("E43 a value equal to the overlay but not the file hash is managed without a question", () => {
    const root = makeProject({ pipeline: { version: 1, verify: { test: "mvnd test" } } });
    writeJson(root, LOCK, {
      pluginVersion: V,
      records: [{ file: PIPELINE_FILE, keyPath: "verify.test", state: "managed", fileHash: valueHash("verify.test", "old"), overlayHash: valueHash("verify.test", "old") }],
    });
    expect(planOf(root, "verify.test")?.action).toBe("managed");
  });
});

describe("E44 conflict policy without answers", () => {
  it("keeps the value and no record, asks again next time", async () => {
    const value = "mvn test && npm --prefix application/frontend-custom test";
    const root = makeProject({ pipeline: { version: 1, verify: { test: value } } });
    for (let i = 0; i < 2; i++) {
      const r = await apply(root);
      expect(readJson(root, PIPELINE_FILE).verify.test).toBe(value);
      const e = r.entries.find((x) => x.keyPath === "verify.test");
      expect(e?.status).toBe("unresolved");
      expect(e?.reason).toContain("unresolved: edited by project");
    }
    expect((readJson(root, LOCK).records as LockRecord[]).some((r) => r.keyPath === "verify.test")).toBe(false);
  });
});

describe("E45 orphaned records", () => {
  async function adoptedWithIntegration() {
    const root = makeProject({ pipeline: BASE_PIPELINE, integration: true });
    await apply(root);
    fs.rmSync(path.join(root, "application/integration-test"), { recursive: true });
    return root;
  }
  it("asks to remove a present value; drops the record", async () => {
    const root = await adoptedWithIntegration();
    const ask = vi.fn(async () => true);
    await apply(root, { removeOrphan: ask });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(readJson(root, PIPELINE_FILE).tests.levels.integration).toBeUndefined();
    expect((readJson(root, LOCK).records as LockRecord[]).some((r) => r.keyPath === "tests.levels.integration")).toBe(false);
  });
  it("asks nothing when the value is already gone", async () => {
    const root = await adoptedWithIntegration();
    const p = readJson(root, PIPELINE_FILE);
    delete p.tests.levels.integration;
    writeJson(root, PIPELINE_FILE, p);
    const ask = vi.fn(async () => true);
    await apply(root, { removeOrphan: ask });
    expect(ask).not.toHaveBeenCalled();
    expect((readJson(root, LOCK).records as LockRecord[]).some((r) => r.keyPath === "tests.levels.integration")).toBe(false);
  });
});

describe("E46 idempotent apply", () => {
  it("a second apply changes no file and reports up to date", async () => {
    const root = makeProject({ mvnw: true, pipeline: BASE_PIPELINE });
    await apply(root);
    const before = snapshot(root);
    const r = await apply(root);
    expect(snapshot(root)).toEqual(before);
    expect(r.upToDate).toBe(true);
    expect(r.message).toBe("up to date");
  });
});

describe("E47 older plugin asks before writing", () => {
  it.each([["declines", { olderPlugin: async () => false }], ["no answers", {}]])("%s → no change, names pi update", async (_n, ask) => {
    const root = makeProject({ pipeline: BASE_PIPELINE });
    writeJson(root, LOCK, { pluginVersion: "0.3.0", records: [] });
    const before = snapshot(root);
    const r = await applyOverlay(root, { pluginVersion: "0.2.0", ask: ask as Asker, globalKbPath: noGlobal() });
    expect(snapshot(root)).toEqual(before);
    expect(r.ok).toBe(false);
    expect(r.message).toContain("pi update npm:@blackbelt-technology/pi-dashboard-judo-plugin");
  });
});

describe("safe writes", () => {
  it("X1 invalid JSON aborts with no write", async () => {
    const root = makeProject({ pipeline: BASE_PIPELINE });
    write(root, SETTINGS_FILE, '{ "a": 1,');
    const before = snapshot(root);
    const r = await apply(root);
    expect(snapshot(root)).toEqual(before);
    expect(r.problems).toEqual([{ file: SETTINGS_FILE, problem: "is invalid JSON" }]);
  });

  it.each([
    ["[]", "is not a JSON object"],
    ['{"version":1,"verify":null}', "wrong type at `verify`"],
  ])("X2 pipeline %s aborts naming the problem", async (text, problem) => {
    const root = makeProject();
    write(root, PIPELINE_FILE, text);
    const before = snapshot(root);
    const r = await apply(root);
    expect(snapshot(root)).toEqual(before);
    expect(r.problems[0].file).toBe(PIPELINE_FILE);
    expect(r.problems[0].problem).toContain(problem);
  });

  it("X3 a symlinked target aborts naming the link", async () => {
    const root = makeProject({ pipeline: BASE_PIPELINE });
    const elsewhere = path.join(tmpDir(), "kb.json");
    fs.writeFileSync(elsewhere, "{}");
    fs.mkdirSync(path.join(root, ".pi/dashboard"), { recursive: true });
    fs.symlinkSync(elsewhere, path.join(root, KB_FILE));
    const before = snapshot(root);
    const r = await apply(root);
    expect(snapshot(root)).toEqual(before);
    expect(r.problems[0]).toMatchObject({ file: KB_FILE });
    expect(r.problems[0].problem).toContain("symbolic link");
  });

  it("X4 apply lock: 9:59 old refuses, 10:01 old is stale", async () => {
    const now = Date.now();
    const at = (ageMs: number) => {
      const root = makeProject({ pipeline: BASE_PIPELINE });
      const lockFile = write(root, ".pi/judo/.apply.lock", "");
      const t = new Date(now - ageMs);
      fs.utimesSync(lockFile, t, t);
      return root;
    };
    const busy = at(9 * 60_000 + 59_000);
    const r1 = await apply(busy, {}, { now: () => now });
    expect(r1.ok).toBe(false);
    expect(r1.message).toContain("another /judo-init apply is running".replace("another", "Another"));
    expect(fs.existsSync(path.join(busy, SETTINGS_FILE))).toBe(false);

    const stale = at(10 * 60_000 + 1_000);
    const r2 = await apply(stale, {}, { now: () => now });
    expect(r2.ok).toBe(true);
    expect(fs.existsSync(path.join(stale, SETTINGS_FILE))).toBe(true);
    expect(fs.existsSync(path.join(stale, ".pi/judo/.apply.lock"))).toBe(false);
  });

  it("X5 a failed rename leaves no lock; the rerun records equal values as managed", async () => {
    const root = makeProject({ pipeline: BASE_PIPELINE });
    let renames = 0;
    const flaky = {
      ...realFs,
      renameSync: (a: fs.PathLike, b: fs.PathLike) => {
        renames++;
        if (renames === 2) throw Object.assign(new Error("EIO: rename failed"), { code: "EIO" });
        return fs.renameSync(a, b);
      },
    };
    const pipelineBefore = fs.readFileSync(path.join(root, PIPELINE_FILE), "utf8");
    const r = await applyOverlay(root, { pluginVersion: V, globalKbPath: noGlobal(), fs: flaky });
    expect(r.ok).toBe(false);
    expect(fs.existsSync(path.join(root, LOCK))).toBe(false);
    expect(fs.readFileSync(path.join(root, PIPELINE_FILE), "utf8")).toBe(pipelineBefore);
    const ask = vi.fn(async () => "keep" as const);
    const r2 = await apply(root, { conflict: ask });
    expect(ask).not.toHaveBeenCalled();
    expect(r2.ok).toBe(true);
    for (const rec of readJson(root, LOCK).records as LockRecord[]) expect(rec.state).toBe("managed");
  });

  it.each([
    ["invalid JSON", (p: string) => fs.writeFileSync(p, "{ nope")],
    [
      "symbolic link",
      (p: string) => {
        const t = path.join(tmpDir(), "real.json");
        fs.writeFileSync(t, JSON.stringify({ sources: [{ kind: "git", ref: "team-docs" }] }));
        fs.symlinkSync(t, p);
      },
    ],
  ])("X6 a broken global KB file (%s) is warned about and not offered", async (_n, makeGlobal) => {
    const root = makeProject({ pipeline: BASE_PIPELINE });
    const g = path.join(tmpDir(), "knowledge_base.json");
    makeGlobal(g);
    const offer = vi.fn(async () => true);
    const r = await applyOverlay(root, { pluginVersion: V, globalKbPath: g, ask: { copyGlobalSources: offer } });
    expect(offer).not.toHaveBeenCalled();
    expect(r.warnings.join(" ")).toContain(g);
    expect(readJson(root, KB_FILE).sources).toEqual([{ kind: "filesystem", ref: "." }, blueprintSource()]);
  });
});

describe("worktreeInit value shape", () => {
  it("is a script hook object the dashboard accepts", () => {
    const v = worktreeInitValue("mvnd") as { gate: string; run: { type: string; command: string } };
    expect(typeof v.gate).toBe("string");
    expect(v.run.type).toBe("script");
    expect(v.run.command.length).toBeGreaterThan(0);
  });

  it("replaces a conflicting value on request", async () => {
    const root = makeProject({ pipeline: { version: 1, verify: { test: "mvn test" } } });
    await apply(root, replace);
    expect(readJson(root, PIPELINE_FILE).verify.test).toBe("mvnd test");
  });
});
