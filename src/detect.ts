/**
 * JUDO project detection, classification, `.generated-files` parsing and the
 * legacy Claude Code file inventory. Pure filesystem reads, no writes.
 */
import { createHash } from "node:crypto";
import nodeFs from "node:fs";
import path from "node:path";

/** The subset of `node:fs` this plugin uses; injectable so tests can simulate failures. */
export type Fs = Pick<
  typeof nodeFs,
  | "existsSync"
  | "readFileSync"
  | "lstatSync"
  | "statSync"
  | "readdirSync"
  | "writeFileSync"
  | "renameSync"
  | "unlinkSync"
  | "rmdirSync"
  | "mkdirSync"
  | "openSync"
  | "closeSync"
  | "realpathSync"
>;

export const realFs: Fs = nodeFs;

export const PROPERTIES_FILE = "judo-version.properties";
export const TEMPLATE_KEY = "judo-esm-fullstack-project-template-version";
export const CLI_KEY = "judo-model-cli-version";
export const LOCK_FILE = ".pi/judo/overlay.lock.json";
export const LEGACY_PATHS = [".claude", "agent-docs", "judospec", "CLAUDE.md"] as const;
/** First develop release of the JUDO template containing JNG-6380 (legacy tooling removed). */
export const LEGACY_CUT = "20261103_151217";

export interface Detection {
  ok: boolean;
  /** The missing marker when `ok` is false. */
  missing?: string;
}

/** Parse a Java `.properties` file (key=value / key: value, `#` and `!` comments). */
export function parseProperties(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith("!")) continue;
    const m = /^([^=:\s]+)\s*[=:]\s*(.*)$/.exec(line);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}

export function readProperties(root: string, fs: Fs = realFs): Record<string, string> {
  return parseProperties(fs.readFileSync(path.join(root, PROPERTIES_FILE), "utf8"));
}

/** `model/*.model` file names of a folder (sorted), `[]` when none. */
export function modelFiles(root: string, fs: Fs = realFs): string[] {
  const dir = path.join(root, "model");
  if (!fs.existsSync(dir)) return [];
  try {
    return (fs.readdirSync(dir) as string[]).filter((n) => n.endsWith(".model")).sort();
  } catch {
    return [];
  }
}

/** Is `root` a JUDO application project root? Names the missing marker when not. */
export function detectJudo(root: string, fs: Fs = realFs): Detection {
  const props = path.join(root, PROPERTIES_FILE);
  if (!fs.existsSync(props)) return { ok: false, missing: PROPERTIES_FILE };
  const text = fs.readFileSync(props, "utf8");
  if (!new RegExp(`^\\s*${TEMPLATE_KEY.replace(/-/g, "\\-")}\\s*[=:]`, "m").test(text)) {
    return { ok: false, missing: `${TEMPLATE_KEY}= key in ${PROPERTIES_FILE}` };
  }
  if (modelFiles(root, fs).length === 0) return { ok: false, missing: "model/*.model" };
  return { ok: true };
}

/**
 * Walk up from `cwd` to the nearest JUDO project root. The walk stops after the first
 * folder containing `.git` (or at the filesystem root). Returns `null` when none.
 */
export function findProjectRoot(cwd: string, fs: Fs = realFs): string | null {
  let dir = path.resolve(cwd);
  for (;;) {
    if (detectJudo(dir, fs).ok) return dir;
    if (fs.existsSync(path.join(dir, ".git"))) return null;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** The marker missing for `cwd`'s nearest candidate (for "not a JUDO application project" reports). */
export function missingMarker(cwd: string, fs: Fs = realFs): string {
  let dir = path.resolve(cwd);
  let first: string | undefined;
  for (;;) {
    const d = detectJudo(dir, fs);
    if (d.ok) return "";
    if (d.missing !== PROPERTIES_FILE) return d.missing ?? PROPERTIES_FILE;
    first ??= d.missing;
    if (fs.existsSync(path.join(dir, ".git"))) break;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return first ?? PROPERTIES_FILE;
}

export interface GeneratedFile {
  path: string;
  md5: string | null;
}

/** Read the root `.generated-files` index (`path,md5` per line). Missing file → `[]`. */
export function readGeneratedFiles(root: string, fs: Fs = realFs): GeneratedFile[] {
  const file = path.join(root, ".generated-files");
  if (!fs.existsSync(file)) return [];
  const out: GeneratedFile[] = [];
  for (const raw of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const comma = line.lastIndexOf(",");
    if (comma > 0 && /^[0-9a-fA-F]{32}$/.test(line.slice(comma + 1).trim())) {
      out.push({ path: line.slice(0, comma).trim(), md5: line.slice(comma + 1).trim().toLowerCase() });
    } else {
      out.push({ path: line, md5: null });
    }
  }
  return out;
}

function isLegacyPath(p: string): boolean {
  const n = p.replace(/\\/g, "/").replace(/^\.\//, "");
  return n === "CLAUDE.md" || LEGACY_PATHS.some((l) => l !== "CLAUDE.md" && (n === l || n.startsWith(`${l}/`)));
}

function lexists(p: string, fs: Fs): boolean {
  try {
    fs.lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

export type ProjectClass = "adopted" | "pre-6380" | "fresh";

export interface Classification {
  cls: ProjectClass;
  reason: string;
}

/** Classify a JUDO project for reporting: adopted / pre-6380 / fresh. */
export function classify(root: string, fs: Fs = realFs): Classification {
  if (fs.existsSync(path.join(root, LOCK_FILE))) return { cls: "adopted", reason: `${LOCK_FILE} exists` };
  const listed = readGeneratedFiles(root, fs).find((g) => isLegacyPath(g.path));
  if (listed) return { cls: "pre-6380", reason: `.generated-files lists ${listed.path}` };
  const present = LEGACY_PATHS.find((l) => lexists(path.join(root, l), fs));
  if (present) return { cls: "pre-6380", reason: `${present} exists` };
  return { cls: "fresh", reason: "no overlay lock and no legacy Claude Code files" };
}

export interface LegacyInventory {
  /** Unmodified generated files: listed in `.generated-files` with a matching MD5. */
  generated: string[];
  /** Everything else: unlisted, modified, links. */
  other: string[];
}

function md5(file: string, fs: Fs): string {
  return createHash("md5").update(fs.readFileSync(file)).digest("hex");
}

/** List legacy Claude Code files (relative paths, links not followed) in two groups. */
export function legacyInventory(root: string, fs: Fs = realFs): LegacyInventory {
  const index = new Map(readGeneratedFiles(root, fs).map((g) => [g.path.replace(/^\.\//, ""), g.md5]));
  const generated: string[] = [];
  const other: string[] = [];
  const visit = (rel: string): void => {
    const abs = path.join(root, rel);
    let st: nodeFs.Stats;
    try {
      st = fs.lstatSync(abs);
    } catch {
      return;
    }
    if (st.isDirectory()) {
      for (const name of (fs.readdirSync(abs) as string[]).sort()) visit(`${rel}/${name}`);
      return;
    }
    const expected = index.get(rel);
    if (st.isFile() && expected && md5(abs, fs) === expected) generated.push(rel);
    else other.push(rel);
  };
  for (const l of LEGACY_PATHS) visit(l);
  return { generated, other };
}

/** Does any legacy path exist (links included)? */
export function hasLegacy(root: string, fs: Fs = realFs): string[] {
  return LEGACY_PATHS.filter((l) => lexists(path.join(root, l), fs));
}
