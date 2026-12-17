#!/usr/bin/env node
// Release guard: the pushed tag `v<semver>` must equal package.json "version".
// Usage: node scripts/check-tag-version.mjs <tag>   (default: $GITHUB_REF_NAME)
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const tag = process.argv[2] ?? process.env.GITHUB_REF_NAME ?? "";
const pkg = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "package.json"), "utf8"));
const version = tag.replace(/^v/, "");
if (!tag || version !== pkg.version) {
  console.error(`tag ${tag || "(none)"} does not match package.json version ${pkg.version}`);
  process.exit(1);
}
console.log(`tag ${tag} matches package.json version ${pkg.version}`);
