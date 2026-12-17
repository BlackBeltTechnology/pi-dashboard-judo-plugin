import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const ROOT = path.resolve(import.meta.dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const packed = (): string[] => {
  const out = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: ROOT, encoding: "utf8" });
  const json = JSON.parse(out) as unknown;
  // npm <= 10 prints an array, npm >= 11 an object keyed by package name.
  const entry = (Array.isArray(json) ? json[0] : Object.values(json as Record<string, unknown>)[0]) as { files: { path: string }[] };
  return entry.files.map((f) => f.path);
};

describe("E1 manifests", () => {
  it("pi and pi-dashboard-plugin fields resolve inside the tarball", () => {
    const files = packed();
    for (const ext of pkg.pi.extensions) expect(files).toContain(ext);
    expect(pkg.pi.skills).toEqual(["skills"]);
    for (const s of ["judo-model", "judo-backend", "judo-frontend"]) expect(files).toContain(`skills/${s}/SKILL.md`);
    expect(files).toContain("agents/judo-modeler.md");
    expect(files).toContain("agents/judo-verifier.md");
    expect(files.some((f) => f.startsWith("test/") || f.endsWith("AGENTS.md"))).toBe(false);
    const m = pkg["pi-dashboard-plugin"];
    expect(m).toMatchObject({ id: "judo", hostApi: "^3.0.0", claims: [] });
    expect(m.displayName).toBeTruthy();
    for (const k of ["bridge", "client", "clientBundle", "server"]) expect(m[k]).toBeUndefined();
    expect(m.projectTypes).toEqual([{ type: "judo", markers: ["judo-version.properties"] }]);
  });

  it("has no runtime dependencies; pi is an optional peer", () => {
    expect(pkg.dependencies).toBeUndefined();
    expect(pkg.peerDependencies).toEqual({ "@earendil-works/pi-coding-agent": "*" });
    expect(pkg.peerDependenciesMeta["@earendil-works/pi-coding-agent"].optional).toBe(true);
  });
});

describe("E2 license", () => {
  it("LICENSE is packed and package.json says MIT", () => {
    expect(packed()).toContain("LICENSE");
    expect(pkg.license).toBe("MIT");
    expect(fs.readFileSync(path.join(ROOT, "LICENSE"), "utf8")).toContain("MIT License");
  });
});

describe("E3 declared compatibility", () => {
  it("judo.supported values, also shown in the README", () => {
    expect(pkg.judo.supported).toEqual({ template: "20261103_151217", judoCli: "20261209_050755" });
    const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
    expect(readme).toContain("20261103_151217");
    expect(readme).toContain("20261209_050755");
  });
});

describe("workflows", () => {
  it("CI runs npm ci, build and test; release checks the tag before publishing", () => {
    const ci = parse(fs.readFileSync(path.join(ROOT, ".github/workflows/ci.yml"), "utf8"));
    const ciRuns = ci.jobs.test.steps.map((s: { run?: string }) => s.run).filter(Boolean);
    expect(ciRuns).toEqual(["npm ci", "npm run build", "npm test"]);
    const rel = parse(fs.readFileSync(path.join(ROOT, ".github/workflows/release.yml"), "utf8"));
    expect(rel.on.push.tags).toEqual(["v*"]);
    const runs: string[] = rel.jobs.publish.steps.map((s: { run?: string }) => s.run).filter(Boolean);
    const at = (needle: string) => runs.findIndex((r) => r.includes(needle));
    expect(at("check-tag-version")).toBeGreaterThanOrEqual(0);
    expect(at("check-tag-version")).toBeLessThan(at("npm publish"));
    expect(at("npm test")).toBeLessThan(at("npm publish"));
    expect(runs[runs.length - 1]).toBe("npm publish --access public");
    const env = rel.jobs.publish.steps.at(-1).env;
    expect(env.NODE_AUTH_TOKEN).toContain("secrets.NPM_TOKEN");
  });
});
