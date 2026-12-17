import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { type Check, runDoctor } from "../src/doctor.ts";
import { applyOverlay, type LockRecord, valueHash } from "../src/overlay.ts";
import { BASE_PIPELINE, git, gitInit, makeProject, noGlobal, OLD_TEMPLATE_V, readJson, snapshot, tmpDir, write, writeJson } from "./helpers.ts";

const SUPPORTED = { template: "20261103_151217", judoCli: "20261209_050755" };
const LOCK = ".pi/judo/overlay.lock.json";
const doctor = (root: string, extra: Record<string, unknown> = {}) =>
  runDoctor(root, { pluginVersion: "0.1.0", supported: SUPPORTED, globalKbPath: noGlobal(), isTracked: () => true, ...extra });
const check = (checks: Check[], name: string) => checks.find((c) => c.name === name) as Check;

async function adopted(o: Parameters<typeof makeProject>[0] = {}) {
  const root = makeProject({ mvnw: true, jar: true, pipeline: BASE_PIPELINE, ...o });
  await applyOverlay(root, { pluginVersion: "0.1.0", globalKbPath: noGlobal() });
  return root;
}

describe("E59 read-only", () => {
  it("never changes a file", async () => {
    for (const root of [makeProject(), await adopted(), makeProject({ template: OLD_TEMPLATE_V })]) {
      const before = snapshot(root);
      doctor(root);
      expect(snapshot(root)).toEqual(before);
    }
  });
});

describe("E60 not adopted", () => {
  it("adoption fails with /judo-init; lock-based checks are skipped", () => {
    const checks = doctor(makeProject({ mvnw: true, jar: true }));
    expect(check(checks, "adoption")).toMatchObject({ status: "fail", fix: "/judo-init" });
    for (const n of ["lock tracking", "drift", "overlay updates", "plugin version"]) expect(check(checks, n).status).toBe("skipped");
  });
});

describe("E61 healthy adopted project", () => {
  it("every check is ok (real git tracking)", async () => {
    const root = await adopted();
    gitInit(root);
    const checks = runDoctor(root, { pluginVersion: "0.1.0", supported: SUPPORTED, globalKbPath: noGlobal() });
    expect(checks.filter((c) => c.status !== "ok")).toEqual([]);
  });
});

describe("E62 drift", () => {
  it("managed edit warns naming file and key; kept unchanged does not; unrecorded entries warn", async () => {
    const root = await adopted();
    const p = readJson(root, ".pi/openspec-pipeline.json");
    p.verify.test = "./mvnw test -X";
    writeJson(root, ".pi/openspec-pipeline.json", p);
    const d1 = check(doctor(root), "drift");
    expect(d1.status).toBe("warn");
    expect(d1.reason).toContain(".pi/openspec-pipeline.json verify.test");
    expect(d1.fix).toBe("/judo-init");

    await applyOverlay(root, { pluginVersion: "0.1.0", globalKbPath: noGlobal(), ask: { conflict: async () => "keep" } });
    expect(check(doctor(root), "drift").status).toBe("ok");

    const late = makeProject({ mvnw: true, jar: true });
    await applyOverlay(late, { pluginVersion: "0.1.0", globalKbPath: noGlobal() });
    writeJson(late, ".pi/openspec-pipeline.json", { version: 1, verify: { test: "npm test" } });
    const d3 = check(doctor(late), "drift");
    expect(d3.status).toBe("warn");
    expect(d3.reason).toContain("verify.test");
    expect(d3.reason).toContain("verify.build");
  });
});

describe("E63 update checks", () => {
  it("older plugin than the lock → warn with pi update", async () => {
    const root = await adopted();
    const lock = readJson(root, LOCK);
    lock.pluginVersion = "0.3.0";
    writeJson(root, LOCK, lock);
    expect(check(doctor(root), "plugin version")).toMatchObject({
      status: "warn",
      fix: "pi update npm:@blackbelt-technology/pi-dashboard-judo-plugin",
    });
  });
  it.each(["managed", "kept"])("a %s record with an old overlay hash → update available", async (state) => {
    const root = await adopted();
    const lock = readJson(root, LOCK);
    lock.records = (lock.records as LockRecord[]).map((r) =>
      r.keyPath === "verify.build" ? { ...r, state, overlayHash: valueHash("verify.build", "old") } : r,
    );
    writeJson(root, LOCK, lock);
    const c = check(doctor(root), "overlay updates");
    expect(c.status).toBe("warn");
    expect(c.reason).toContain("update available");
    expect(c.fix).toBe("/judo-init");
  });
});

describe("E64 compatibility", () => {
  it("old template warns; supported judo-cli ok; SNAPSHOT judo-cli unknown", () => {
    const old = doctor(makeProject({ template: OLD_TEMPLATE_V }));
    expect(check(old, "template compatibility")).toMatchObject({ status: "warn", fix: "./judo.sh update" });
    expect(check(old, "judo-cli compatibility").status).toBe("ok");
    const snap = doctor(makeProject({ cliVersion: "1.1.0-SNAPSHOT" }));
    expect(check(snap, "judo-cli compatibility").status).toBe("warn");
    expect(check(snap, "judo-cli compatibility").reason).toContain("unknown version");
  });
});

describe("E65 setup checks", () => {
  it("missing jar warns with the restore command", () => {
    const c = check(doctor(makeProject({ mvnw: true })), "judo-cli");
    expect(c.status).toBe("warn");
    expect(c.fix).toContain("./mvnw -q -N dependency:copy");
  });
  it("HTTPS judo-blueprint is ok; no blueprint fails", () => {
    const https = makeProject();
    writeJson(https, ".pi/dashboard/knowledge_base.json", { sources: [{ kind: "git", ref: "https://github.com/BlackBeltTechnology/judo-blueprint" }] });
    expect(check(doctor(https), "KB wiring").status).toBe("ok");
    const none = makeProject();
    writeJson(none, ".pi/dashboard/knowledge_base.json", { sources: [{ kind: "filesystem", ref: "." }] });
    expect(check(doctor(none), "KB wiring")).toMatchObject({ status: "fail", fix: "/judo-init" });
  });
  it("legacy .claude warns", () => {
    const root = makeProject();
    write(root, ".claude/x.md", "x");
    const c = check(doctor(root), "legacy");
    expect(c).toMatchObject({ status: "warn", fix: "/judo-init" });
    expect(c.reason).toContain(".claude");
  });
});

describe("E66 Maven availability without mvnw", () => {
  it("warns when mvnd is not on PATH, ok when it is", () => {
    const root = makeProject();
    const empty = tmpDir("judo-path-");
    expect(check(doctor(root, { env: { PATH: empty } }), "Maven availability").status).toBe("warn");
    write(empty, "mvnd", "#!/bin/sh\n");
    fs.chmodSync(path.join(empty, "mvnd"), 0o755);
    expect(check(doctor(root, { env: { PATH: empty } }), "Maven availability").status).toBe("ok");
  });
});

describe("E67 lock tracking", () => {
  it("an untracked lock warns", async () => {
    const root = await adopted();
    gitInit(root);
    git(root, "rm", "-q", "--cached", LOCK);
    const c = check(runDoctor(root, { pluginVersion: "0.1.0", supported: SUPPORTED, globalKbPath: noGlobal() }), "lock tracking");
    expect(c.status).toBe("warn");
  });
});

describe("X7 broken file", () => {
  it("invalid pipeline JSON is a fail naming the file; nothing written", () => {
    const root = makeProject();
    write(root, ".pi/openspec-pipeline.json", "{ broken");
    const before = snapshot(root);
    const checks = doctor(root);
    expect(checks.some((c) => c.status === "fail" && c.reason.includes(".pi/openspec-pipeline.json"))).toBe(true);
    expect(snapshot(root)).toEqual(before);
  });
});
