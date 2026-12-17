import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { tmpDir } from "./helpers.ts";

const SCRIPT = path.resolve(import.meta.dirname, "../scripts/check-tag-version.mjs");

function runIn(version: string, tag: string) {
  const dir = tmpDir("judo-rel-");
  fs.mkdirSync(path.join(dir, "scripts"));
  fs.copyFileSync(SCRIPT, path.join(dir, "scripts/check-tag-version.mjs"));
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ version }));
  return spawnSync("node", ["scripts/check-tag-version.mjs", tag], { cwd: dir, encoding: "utf8" });
}

describe("E72 tag vs package.json version", () => {
  it("v0.1.0 with version 0.1.0 passes", () => {
    expect(runIn("0.1.0", "v0.1.0").status).toBe(0);
  });
  it("v0.1.1 with version 0.1.0 fails naming both", () => {
    const r = runIn("0.1.0", "v0.1.1");
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("v0.1.1");
    expect(r.stderr).toContain("0.1.0");
  });
});
