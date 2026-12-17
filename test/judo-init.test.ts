import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { realFs } from "../src/detect.ts";
import { createExtension } from "../src/extension.ts";
import { deleteLegacy, type InitUI, runJudoInit } from "../src/init.ts";
import { fakeCtx, fakePi } from "./fake-pi.ts";
import { BASE_PIPELINE, makeProject, md5, noGlobal, OLD_TEMPLATE_V, snapshot, tmpDir, write, writeJson } from "./helpers.ts";

const V = "0.1.0";
const ui = (o: { hasUI?: boolean; confirm?: (title: string, msg: string) => boolean; select?: string } = {}) => {
  const asked: { title: string; message: string }[] = [];
  const u: InitUI = {
    hasUI: o.hasUI ?? true,
    confirm: async (title, message) => {
      asked.push({ title, message });
      return o.confirm ? o.confirm(title, message) : true;
    },
    select: async () => o.select,
  };
  return { u, asked };
};
const init = (cwd: string, u: InitUI, extra: Record<string, unknown> = {}) =>
  runJudoInit({ cwd, ui: u, pluginVersion: V, globalKbPath: noGlobal(), ...extra });

describe("E49 non-JUDO folder", () => {
  it("/judo-init reports the missing marker and writes nothing", async () => {
    const dir = tmpDir();
    const before = snapshot(dir);
    const pi = fakePi();
    createExtension({ pluginVersion: V, supported: { template: "20261103_151217", judoCli: "20261209_050755" }, globalKbPath: noGlobal() })(pi.api);
    await pi.commands.get("judo-init")?.handler("", fakeCtx({ cwd: dir, confirm: true }).ctx);
    expect(pi.messages[0].content).toContain("not a JUDO application project");
    expect(pi.messages[0].content).toContain("judo-version.properties");
    expect(snapshot(dir)).toEqual(before);
  });
});

describe("E50 classification is printed", () => {
  it("pre-6380 with the .generated-files reason", async () => {
    const root = makeProject({ template: OLD_TEMPLATE_V, model: "GhibliJudo" });
    write(root, ".generated-files", `.claude/agents/judo-verifier.md,${md5("x")}\n`);
    const out = await init(root, ui({ hasUI: false }).u);
    expect(out).toContain("pre-6380");
    expect(out).toContain(".generated-files");
  });
});

describe("E51 confirm before writing", () => {
  it("declining writes nothing", async () => {
    const root = makeProject({ pipeline: BASE_PIPELINE });
    const before = snapshot(root);
    const out = await init(root, ui({ confirm: () => false }).u);
    expect(snapshot(root)).toEqual(before);
    expect(out).toContain("Declined");
  });
  it("without a UI the plan is printed and nothing written", async () => {
    const root = makeProject({ pipeline: BASE_PIPELINE });
    const before = snapshot(root);
    const out = await init(root, ui({ hasUI: false }).u);
    expect(snapshot(root)).toEqual(before);
    expect(out).toContain("Plan:");
    expect(out).toContain("Rerun /judo-init interactively");
  });
});

describe("E52 trust notes", () => {
  it("names worktree-init, openspec-pipeline and KB remote-source trust", async () => {
    const root = makeProject({ pipeline: { version: 1, verify: { test: "mvn test" } } });
    const out = await init(root, ui({ hasUI: false }).u);
    expect(out).toContain("worktree-init trust");
    expect(out).toContain("openspec-pipeline trust");
    expect(out).toContain("KB remote-source trust");
  });
});

describe("E53 apply report", () => {
  it("lists entry statuses and ends with the commit reminder", async () => {
    const root = makeProject({ pipeline: BASE_PIPELINE, jar: true });
    const out = await init(root, ui().u);
    expect(out).toMatch(/- created: \.pi\/settings\.json `worktreeInit`/);
    expect(out).toMatch(/- skipped: \.pi\/openspec-pipeline\.json `tests\.levels\.integration`/);
    const last = out.trim().split("\n").pop() ?? "";
    for (const f of [".pi/settings.json", ".pi/openspec-pipeline.json", ".pi/dashboard/knowledge_base.json", ".pi/judo/overlay.lock.json"]) {
      expect(last).toContain(f);
    }
  });

  it("re-run on an adopted project reports up to date and changes nothing", async () => {
    const root = makeProject({ pipeline: BASE_PIPELINE, jar: true });
    await init(root, ui().u);
    const before = snapshot(root);
    const out = await init(root, ui().u);
    expect(snapshot(root)).toEqual(before);
    expect(out).toContain("up to date");
  });
});

describe("legacy cleanup", () => {
  it("E54 generated group only: 173 deleted, others stay, index untouched", async () => {
    const root = makeProject({ pipeline: BASE_PIPELINE, jar: true });
    const lines: string[] = [];
    for (let i = 0; i < 173; i++) {
      const rel = `.claude/agents/a${i}.md`;
      write(root, rel, `agent ${i}`);
      lines.push(`${rel},${md5(`agent ${i}`)}`);
    }
    write(root, ".claude/settings.json", "modified");
    lines.push(`.claude/settings.json,${md5("as generated")}`);
    write(root, ".claude/settings.local.json", "{}");
    write(root, ".generated-files", `${lines.join("\n")}\n`);
    const indexBefore = fs.readFileSync(path.join(root, ".generated-files"), "utf8");
    const out = await init(root, ui({ confirm: (t) => !t.startsWith("Delete") || t.includes("unmodified generated") }).u);
    expect(fs.existsSync(path.join(root, ".claude/agents"))).toBe(false);
    expect(fs.existsSync(path.join(root, ".claude/settings.json"))).toBe(true);
    expect(fs.existsSync(path.join(root, ".claude/settings.local.json"))).toBe(true);
    expect(fs.readFileSync(path.join(root, ".generated-files"), "utf8")).toBe(indexBefore);
    expect(out).toContain("Deleted 173 unmodified generated legacy files");
    expect(out).toContain("Kept 2 other legacy files");
  });

  it("E55 an adopted project with CLAUDE.md is offered removal", async () => {
    const root = makeProject({ pipeline: BASE_PIPELINE, jar: true });
    await init(root, ui().u);
    write(root, "CLAUDE.md", "# again");
    const { u, asked } = ui({ confirm: () => false });
    await init(root, u);
    expect(asked.some((a) => a.title.startsWith("Delete 1 other legacy files"))).toBe(true);
  });

  it("E56 a symlinked .claude is unlinked, its target untouched", async () => {
    const root = makeProject({ pipeline: BASE_PIPELINE, jar: true });
    const target = tmpDir("judo-outside-");
    write(target, "one.md", "1");
    write(target, "two.md", "2");
    fs.symlinkSync(target, path.join(root, ".claude"));
    await init(root, ui().u);
    expect(() => fs.lstatSync(path.join(root, ".claude"))).toThrow();
    expect(fs.readdirSync(target).sort()).toEqual(["one.md", "two.md"]);
  });

  it.each([
    [OLD_TEMPLATE_V, true],
    ["1.0.0.20261103_151216_x_develop", true],
    ["1.0.0.20261103_151217_x_develop", false],
    ["1.0.4-SNAPSHOT", true],
  ])("E57 template %s → generate-root warning %s", async (template, shown) => {
    const root = makeProject({ template, pipeline: BASE_PIPELINE, jar: true });
    write(root, "CLAUDE.md", "# legacy");
    const { u, asked } = ui({ confirm: (t) => !t.startsWith("Delete") });
    await init(root, u);
    const prompt = asked.find((a) => a.title.startsWith("Delete"));
    expect(prompt).toBeDefined();
    expect(prompt?.message.includes("generate-root")).toBe(shown);
  });

  it("X9 a file that cannot be deleted is reported; the rest of the group goes", () => {
    const root = makeProject();
    const files = [0, 1, 2, 3, 4].map((i) => write(root, `.claude/f${i}.md`, `${i}`)).map((a) => path.relative(root, a));
    const stub = {
      ...realFs,
      unlinkSync: (p: fs.PathLike) => {
        if (String(p).endsWith("f2.md")) throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
        fs.unlinkSync(p);
      },
    };
    const r = deleteLegacy(root, files, stub);
    expect(r.deleted).toHaveLength(4);
    expect(r.failed).toEqual([{ path: ".claude/f2.md", reason: "permission denied" }]);
    expect(fs.existsSync(path.join(root, ".claude/f2.md"))).toBe(true);
  });
});

describe("E58 judo-cli availability", () => {
  it("reports the jar-only restore command with the version and never builds", async () => {
    const root = makeProject({ pipeline: BASE_PIPELINE });
    const out = await init(root, ui({ hasUI: false }).u);
    const v = "1.1.0.20261209_050755_9febb77c_develop";
    expect(out).toContain(`-N dependency:copy -Dartifact=hu.blackbelt.judo.runtime:judo-model-cli:${v}:jar:standalone`);
    expect(out).toContain(`mv target/judo-model-cli-${v}-standalone.jar target/judo-cli.jar`);
    expect(out).not.toContain("generate-root");
    expect(fs.existsSync(path.join(root, "target"))).toBe(false);
  });

  it("an unknown judo-cli version names ./judo.sh update", async () => {
    const root = makeProject({ cliVersion: null, pipeline: BASE_PIPELINE });
    const out = await init(root, ui({ hasUI: false }).u);
    expect(out).toContain("version is unknown");
    expect(out).toContain("./judo.sh update");
  });
});

describe("conflicts are asked through the UI", () => {
  it("keep / replace via select", async () => {
    const root = makeProject({ pipeline: { version: 1, verify: { test: "mvn test" } }, jar: true });
    await init(root, ui({ select: "Replace with the overlay value" }).u);
    expect(JSON.parse(fs.readFileSync(path.join(root, ".pi/openspec-pipeline.json"), "utf8")).verify.test).toBe("mvnd test");
    writeJson(root, ".pi/openspec-pipeline.json", { version: 1, verify: { test: "custom" } });
    await init(root, ui({ select: "Keep the project value" }).u);
    expect(JSON.parse(fs.readFileSync(path.join(root, ".pi/openspec-pipeline.json"), "utf8")).verify.test).toBe("custom");
  });
});
