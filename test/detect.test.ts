import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { classify, detectJudo, findProjectRoot, legacyInventory, readGeneratedFiles } from "../src/detect.ts";
import { makeProject, md5, tmpDir, write } from "./helpers.ts";

describe("E4 detectJudo decision table", () => {
  it("only key + model is a JUDO project; the others name the missing marker", () => {
    expect(detectJudo(makeProject()).ok).toBe(true);
    expect(detectJudo(makeProject({ model: null }))).toEqual({ ok: false, missing: "model/*.model" });
    const noKey = makeProject({ template: null });
    expect(detectJudo(noKey).ok).toBe(false);
    expect(detectJudo(noKey).missing).toContain("judo-esm-fullstack-project-template-version");
    expect(detectJudo(tmpDir())).toEqual({ ok: false, missing: "judo-version.properties" });
  });
});

describe("project root discovery", () => {
  it("E5 finds the root from a subfolder (GhibliPOC shape, .git at the root)", () => {
    const root = makeProject({ model: "GhibliJudo" });
    fs.mkdirSync(path.join(root, ".git"));
    const sub = path.join(root, "application/frontend-react/admin");
    fs.mkdirSync(sub, { recursive: true });
    expect(findProjectRoot(sub)).toBe(root);
  });

  it("E6 finds a JUDO project nested in a larger repository", () => {
    const repo = tmpDir("judo-repo-");
    fs.mkdirSync(path.join(repo, ".git"));
    const shop = makeProject({ dir: path.join(repo, "apps/shop") });
    fs.mkdirSync(path.join(shop, "application"), { recursive: true });
    expect(findProjectRoot(path.join(shop, "application"))).toBe(shop);
  });

  it("E7 stops at the folder containing .git (markers above it are ignored)", () => {
    const outer = makeProject();
    const repo = path.join(outer, "inner-repo");
    fs.mkdirSync(path.join(repo, ".git"), { recursive: true });
    fs.mkdirSync(path.join(repo, "src"));
    expect(findProjectRoot(path.join(repo, "src"))).toBeNull();
  });
});

describe("E9 .generated-files format", () => {
  it("reads path,md5 lines and lines without a checksum", () => {
    const root = makeProject();
    write(root, ".generated-files", ".claude/agents/judo-archiver.md,00f41b0b0000000000000000000000ab\nCLAUDE.md\n");
    expect(readGeneratedFiles(root)).toEqual([
      { path: ".claude/agents/judo-archiver.md", md5: "00f41b0b0000000000000000000000ab" },
      { path: "CLAUDE.md", md5: null },
    ]);
  });
});

describe("E10 classification decision table", () => {
  it("adopted / pre-6380 by index / pre-6380 by path / fresh", () => {
    const adopted = makeProject();
    write(adopted, ".pi/judo/overlay.lock.json", "{}");
    write(adopted, ".claude/x.md", "x");
    expect(classify(adopted).cls).toBe("adopted");

    const byIndex = makeProject();
    write(byIndex, ".generated-files", `.claude/x.md,${md5("x")}\n`);
    expect(classify(byIndex)).toEqual({ cls: "pre-6380", reason: ".generated-files lists .claude/x.md" });

    const byPath = makeProject();
    write(byPath, "CLAUDE.md", "# legacy");
    expect(classify(byPath)).toEqual({ cls: "pre-6380", reason: "CLAUDE.md exists" });

    expect(classify(makeProject()).cls).toBe("fresh");
  });
});

describe("E11 legacy inventory groups", () => {
  it("matching MD5 → generated; modified or unlisted → other", () => {
    const root = makeProject();
    write(root, ".claude/a.md", "generated a");
    write(root, ".claude/settings.json", "modified locally");
    write(root, ".claude/settings.local.json", "{}");
    write(
      root,
      ".generated-files",
      `.claude/a.md,${md5("generated a")}\n.claude/settings.json,${md5("as generated")}\n`,
    );
    const inv = legacyInventory(root);
    expect(inv.generated).toEqual([".claude/a.md"]);
    expect(inv.other).toEqual([".claude/settings.json", ".claude/settings.local.json"]);
  });
});
