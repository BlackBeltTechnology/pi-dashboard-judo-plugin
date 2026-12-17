import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const ROOT = path.resolve(import.meta.dirname, "..");
const SKILLS = ["judo-model", "judo-backend", "judo-frontend"].map((s) => `skills/${s}/SKILL.md`);
const AGENTS = ["agents/judo-modeler.md", "agents/judo-verifier.md"];
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const frontmatter = (rel: string) => {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(read(rel));
  if (!m) throw new Error(`${rel}: no frontmatter`);
  return parse(m[1]) as Record<string, unknown>;
};

const SHARED_RULES: [string, RegExp][] = [
  ["model via judo-cli", /Never read or edit `model\/\*\.model` content directly[\s\S]*judo-cli/],
  ["generated files", /Never hand-edit generated files unless they are listed in `\.generator-ignore`/],
  ["build toolchain", /Build with `\.\/judo\.sh`, or with `\.\/mvnw` when the project has it and `mvnd` otherwise; never bare `mvn`/],
  ["pnpmw", /Use `\.\/pnpmw` when the project has it/],
  ["consent", /Destructive `\.\/judo\.sh` operations[^\n]*need the user's consent/],
  ["knowledge base", /Look up JUDO patterns in the knowledge base/],
];

describe("E68 shared rules and no Claude Code references", () => {
  it.each([...SKILLS, ...AGENTS])("%s", (rel) => {
    const text = read(rel);
    for (const [name, re] of SHARED_RULES) expect(re.test(text), `${rel}: ${name}`).toBe(true);
    expect(String(frontmatter(rel).description)).toContain("JUDO application projects only");
    for (const banned of [".claude/", "PostToolUse", "CLAUDE.md"]) expect(text.includes(banned), `${rel}: ${banned}`).toBe(false);
  });

  it("judo-verifier forbids destructive judo.sh operations", () => {
    expect(read("agents/judo-verifier.md")).toMatch(/never run destructive `\.\/judo\.sh` operations/);
  });
});

describe("E69 subagent tool lists", () => {
  it("tools is a YAML list; modeler has bash/read/kb_search/kb_get; verifier has no write/edit", () => {
    const modeler = frontmatter("agents/judo-modeler.md").tools as string[];
    const verifier = frontmatter("agents/judo-verifier.md").tools as string[];
    expect(Array.isArray(modeler)).toBe(true);
    expect(Array.isArray(verifier)).toBe(true);
    for (const t of ["bash", "read", "kb_search", "kb_get"]) expect(modeler).toContain(t);
    expect(verifier).not.toContain("write");
    expect(verifier).not.toContain("edit");
  });
});

describe("E70 judo-model skill content", () => {
  it("covers the CLI workflow, merge, generate and the jar-only restore", () => {
    const text = read("skills/judo-model/SKILL.md");
    expect(text).toContain("java -jar target/judo-cli.jar -m model/<Name>.model");
    for (const cmd of ["query", "graphql", "create", "update", "delete", "validate", "save", "discard", "merge"]) {
      expect(text).toMatch(new RegExp(`\\b${cmd}\\b`));
    }
    expect(text).toMatch(/One writer per model/);
    expect(text).toContain("./judo.sh generate");
    expect(text).toMatch(/deletes `target\/` and with it\s+`target\/judo-cli\.jar`/);
    expect(text).toContain("-N dependency:copy -Dartifact=hu.blackbelt.judo.runtime:judo-model-cli:<v>:jar:standalone");
    expect(text).toMatch(/Do not use `\.\/judo\.sh generate-root` to get the jar back/);
  });
});

describe("E71 KB optional in judo-modeler", () => {
  it("tells the agent to continue without the knowledge base and say so", () => {
    expect(read("agents/judo-modeler.md")).toMatch(/If `kb_search` is not available in this session, continue without the knowledge base\s+and say so/);
  });
});
