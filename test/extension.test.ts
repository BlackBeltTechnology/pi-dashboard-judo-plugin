import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { realFs } from "../src/detect.ts";
import { createExtension } from "../src/extension.ts";
import { fakeCtx, fakePi, toolCall } from "./fake-pi.ts";
import { makeProject, noGlobal, tmpDir } from "./helpers.ts";

const deps = { pluginVersion: "0.1.0", supported: { template: "20261103_151217", judoCli: "20261209_050755" }, globalKbPath: noGlobal() };

describe("E29 registration", () => {
  it("registers /judo-init and /judo-doctor once and exactly one tool_call handler", () => {
    const pi = fakePi();
    createExtension(deps)(pi.api);
    expect(pi.registerCount).toEqual({ "judo-init": 1, "judo-doctor": 1 });
    expect(pi.handlers.get("tool_call")).toHaveLength(1);
  });

  it("the default export is the extension factory output", async () => {
    const mod = await import("../src/extension.ts");
    expect(typeof mod.default).toBe("function");
  });
});

describe("E27 inactive outside JUDO projects", () => {
  it("does not block mvn test in a non-JUDO folder", async () => {
    const pi = fakePi();
    createExtension(deps)(pi.api);
    const { ctx } = fakeCtx({ cwd: tmpDir() });
    expect(await toolCall(pi, ctx, "bash", { command: "mvn test" })).toBeUndefined();
  });
});

describe("E28 consent through the UI", () => {
  const setup = (opts: { hasUI: boolean; confirm?: boolean }) => {
    const root = makeProject({ mvnw: true });
    const pi = fakePi();
    createExtension(deps)(pi.api);
    const c = fakeCtx({ cwd: root, hasUI: opts.hasUI, confirm: opts.confirm });
    return { pi, ...c };
  };
  it("yes → allowed", async () => {
    const { pi, ctx, asked } = setup({ hasUI: true, confirm: true });
    expect(await toolCall(pi, ctx, "bash", { command: "./judo.sh prune -y" })).toBeUndefined();
    expect(asked).toHaveLength(1);
  });
  it("no → blocked", async () => {
    const { pi, ctx } = setup({ hasUI: true, confirm: false });
    expect((await toolCall(pi, ctx, "bash", { command: "./judo.sh prune -y" }))?.block).toBe(true);
  });
  it("no UI → blocked naming user consent", async () => {
    const { pi, ctx, asked } = setup({ hasUI: false });
    const r = await toolCall(pi, ctx, "bash", { command: "./judo.sh prune -y" });
    expect(r?.block).toBe(true);
    expect(r?.reason).toContain("user consent");
    expect(asked).toHaveLength(0);
  });
  it("a plain block reaches the agent with its reason", async () => {
    const { pi, ctx } = setup({ hasUI: true });
    const r = await toolCall(pi, ctx, "bash", { command: "mvn test" });
    expect(r).toMatchObject({ block: true });
    expect(r?.reason).toContain("./mvnw test");
  });
});

describe("X8 guard errors fail closed", () => {
  it("an unreadable judo-version.properties blocks with JUDO guard error", async () => {
    const root = makeProject({ mvnw: true });
    let fail = false;
    const fsStub = {
      ...realFs,
      readFileSync: ((p: fs.PathOrFileDescriptor, o?: unknown) => {
        if (fail && String(p).endsWith("judo-version.properties")) {
          throw Object.assign(new Error("EACCES: permission denied, open 'judo-version.properties'"), { code: "EACCES" });
        }
        return fs.readFileSync(p, o as BufferEncoding);
      }) as typeof fs.readFileSync,
    };
    const pi = fakePi();
    createExtension({ ...deps, fs: fsStub })(pi.api);
    const { ctx } = fakeCtx({ cwd: path.join(root) });
    expect(await toolCall(pi, ctx, "bash", { command: "./mvnw test" })).toBeUndefined(); // root detected and cached
    fail = true;
    const r = await toolCall(pi, ctx, "bash", { command: "./mvnw test" });
    expect(r?.block).toBe(true);
    expect(r?.reason.startsWith("JUDO guard error:")).toBe(true);
  });
});
