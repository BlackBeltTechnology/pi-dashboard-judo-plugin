/**
 * `/judo-init`: classify the project, show the overlay plan with trust notes, apply it after
 * confirmation, offer legacy Claude Code cleanup and report the judo-cli jar state.
 * UI-agnostic: driven through the small `InitUI` interface so tests use fakes.
 */
import path from "node:path";
import {
  CLI_KEY,
  classify,
  findProjectRoot,
  type Fs,
  LEGACY_CUT,
  legacyInventory,
  LOCK_FILE,
  missingMarker,
  PROPERTIES_FILE,
  readProperties,
  realFs,
  TEMPLATE_KEY,
} from "./detect.ts";
import {
  type ApplyResult,
  applyOverlay,
  BLUEPRINT_KEY,
  KB_FILE,
  PIPELINE_FILE,
  type PlanItem,
  planOverlay,
  readOverlayState,
  type ReadOptions,
  SETTINGS_FILE,
} from "./overlay.ts";
import { compareJudoVersion } from "./version.ts";

export interface InitUI {
  hasUI: boolean;
  confirm(title: string, message: string): Promise<boolean>;
  select(title: string, options: string[]): Promise<string | undefined>;
}

export interface InitOptions extends ReadOptions {
  cwd: string;
  ui: InitUI;
  pluginVersion: string;
}

export const COMMIT_FILES = [SETTINGS_FILE, PIPELINE_FILE, KB_FILE, LOCK_FILE];

/** The jar-only judo-cli restore command, or `null` when the judo-cli version is unknown. */
export function restoreCommand(root: string, fs: Fs = realFs): string | null {
  let version: string | undefined;
  try {
    version = readProperties(root, fs)[CLI_KEY];
  } catch {
    version = undefined;
  }
  if (!version) return null;
  const mvn = fs.existsSync(path.join(root, "mvnw")) ? "./mvnw" : "mvnd";
  return (
    `${mvn} -q -N dependency:copy -Dartifact=hu.blackbelt.judo.runtime:judo-model-cli:${version}:jar:standalone ` +
    `-DoutputDirectory=target -Dmdep.overWriteReleases=true && mv target/judo-model-cli-${version}-standalone.jar target/judo-cli.jar`
  );
}

/** One-paragraph judo-cli jar status with the restore instruction when missing. */
export function judoCliStatus(root: string, fs: Fs = realFs): { present: boolean; text: string; fix: string } {
  if (fs.existsSync(path.join(root, "target", "judo-cli.jar"))) {
    return { present: true, text: "target/judo-cli.jar is present.", fix: "" };
  }
  const cmd = restoreCommand(root, fs);
  if (!cmd) {
    const fix = "./judo.sh update";
    return {
      present: false,
      text: `target/judo-cli.jar is missing and the judo-cli version is unknown (${PROPERTIES_FILE} has no ${CLI_KEY}). Run \`${fix}\` to record it, then rerun /judo-init.`,
      fix,
    };
  }
  return { present: false, text: `target/judo-cli.jar is missing. Restore only the jar with:\n\n    ${cmd}`, fix: cmd };
}

export interface DeleteResult {
  deleted: string[];
  failed: { path: string; reason: string }[];
}

function errReason(e: unknown): string {
  const code = (e as NodeJS.ErrnoException).code;
  if (code === "EACCES" || code === "EPERM") return "permission denied";
  if (code === "EBUSY") return "file busy";
  return (e as Error).message;
}

/** Delete the given legacy paths without following links; remove folders left empty. Continues on failure. */
export function deleteLegacy(root: string, rels: string[], fs: Fs = realFs): DeleteResult {
  const result: DeleteResult = { deleted: [], failed: [] };
  const dirs = new Set<string>();
  for (const rel of rels) {
    const abs = path.join(root, rel);
    try {
      const st = fs.lstatSync(abs);
      if (st.isDirectory()) {
        dirs.add(rel);
        continue;
      }
      fs.unlinkSync(abs);
      result.deleted.push(rel);
      for (let d = path.dirname(rel); d !== "." && d !== ""; d = path.dirname(d)) dirs.add(d);
    } catch (e) {
      result.failed.push({ path: rel, reason: errReason(e) });
    }
  }
  // Remove now-empty folders, deepest first (never following links: lstat).
  for (const rel of [...dirs].sort((a, b) => b.length - a.length)) {
    const abs = path.join(root, rel);
    try {
      const st = fs.lstatSync(abs);
      if (st.isDirectory() && (fs.readdirSync(abs) as string[]).length === 0) fs.rmdirSync(abs);
    } catch {
      /* non-empty or gone */
    }
  }
  return result;
}

/** Warning shown before legacy deletion when the template would regenerate the files. */
export function oldTemplateWarning(root: string, fs: Fs = realFs): string | null {
  let version: string | undefined;
  try {
    version = readProperties(root, fs)[TEMPLATE_KEY];
  } catch {
    version = undefined;
  }
  const cmp = compareJudoVersion(version, LEGACY_CUT);
  if (cmp === "lower" || cmp === "unknown") {
    return (
      `The project template (${version ?? "unknown version"}) predates ${LEGACY_CUT}: \`./judo.sh generate-root\` recreates ` +
      "the generated legacy files until the template is upgraded (`./judo.sh update`)."
    );
  }
  return null;
}

const CHANGING = new Set(["create", "update", "conflict", "orphan"]);

function describePlan(items: PlanItem[]): string[] {
  const verb: Record<string, string> = {
    create: "create",
    update: "update",
    conflict: "ask (conflict)",
    orphan: "drop record (orphaned)",
    managed: "unchanged",
    kept: "kept",
    skip: "skip",
  };
  return items.map((i) => `- ${i.file} \`${i.keyPath}\`: ${verb[i.action]} — ${i.reason}`);
}

/** Trust approvals needed because the plan changes hashed commands or adds remote sources. */
export function trustNotes(items: PlanItem[]): string[] {
  const notes: string[] = [];
  const changes = (pred: (i: PlanItem) => boolean): boolean => items.some((i) => CHANGING.has(i.action) && pred(i));
  if (changes((i) => i.keyPath === "worktreeInit")) {
    notes.push("A changed `worktreeInit` needs worktree-init trust: approve the hook in the dashboard before new worktrees run it.");
  }
  if (changes((i) => i.file === PIPELINE_FILE)) {
    notes.push("Changed `.pi/openspec-pipeline.json` commands need openspec-pipeline trust again: run `openspec-pipeline trust --grant` in a terminal.");
  }
  if (changes((i) => i.keyPath === BLUEPRINT_KEY)) {
    notes.push("New remote KB sources (judo-blueprint, any copied global source) need KB remote-source trust before they are indexed.");
  }
  return notes;
}

function formatApply(r: ApplyResult): string[] {
  const lines: string[] = [];
  if (!r.ok) {
    lines.push(r.message ?? "The overlay was not applied.");
    return lines;
  }
  lines.push(r.upToDate ? "Overlay: up to date." : "Overlay result:");
  for (const e of r.entries) lines.push(`- ${e.status}: ${e.file} \`${e.keyPath}\` — ${e.reason}`);
  for (const w of r.warnings) lines.push(`Warning: ${w}`);
  if (r.hiddenSources.length) {
    lines.push(`Global KB sources not copied (hidden for this project): ${r.hiddenSources.join(", ")}`);
  }
  return lines;
}

/** Run `/judo-init` and return the report text. */
export async function runJudoInit(opts: InitOptions): Promise<string> {
  const fs = opts.fs ?? realFs;
  const { ui } = opts;
  const root = findProjectRoot(opts.cwd, fs);
  if (!root) {
    return `/judo-init: not a JUDO application project (missing ${missingMarker(opts.cwd, fs)}). Nothing was written.`;
  }
  const out: string[] = [`/judo-init — JUDO project at ${root}`];
  const cls = classify(root, fs);
  out.push(`Class: ${cls.cls} (${cls.reason})`);

  const { state, problems } = readOverlayState(root, opts);
  if (!state) {
    out.push("Nothing was written; fix these files first:");
    for (const p of problems) out.push(`- ${p.file} ${p.problem}`);
    return out.join("\n");
  }
  const plan = planOverlay(state, opts.pluginVersion);
  const needsApply =
    !state.lock || state.lock.pluginVersion !== opts.pluginVersion || plan.some((i) => CHANGING.has(i.action));
  out.push("", "Plan:", ...describePlan(plan));
  const notes = trustNotes(plan);
  if (notes.length) out.push("", "Trust approvals needed:", ...notes.map((n) => `- ${n}`));
  const jar = judoCliStatus(root, fs);
  const inv = legacyInventory(root, fs);
  const legacyCount = inv.generated.length + inv.other.length;

  if (!ui.hasUI) {
    out.push("", jar.text);
    if (legacyCount) out.push(`Legacy Claude Code files present: ${legacyCount} (removal needs confirmation).`);
    out.push("", "No UI in this session: nothing was written. Rerun /judo-init interactively to apply.");
    return out.join("\n");
  }

  if (needsApply) {
    const ok = await ui.confirm("Apply the JUDO overlay?", out.join("\n"));
    if (!ok) {
      out.push("", "Declined: no file was created or changed.");
      return out.join("\n");
    }
    const result = await applyOverlay(root, {
      ...opts,
      ask: {
        olderPlugin: async (lockV, installed) =>
          ui.confirm(
            "Older plugin",
            `A newer plugin (${lockV}) wrote this overlay; installed is ${installed}. Write anyway? Prefer \`pi update npm:@blackbelt-technology/pi-dashboard-judo-plugin\`.`,
          ),
        conflict: async (item) => {
          const choice = await ui.select(
            `${item.file} \`${item.keyPath}\` — ${item.reason}\n\nCurrent: ${JSON.stringify(item.current)}\nOverlay: ${JSON.stringify(item.overlay)}`,
            ["Keep the project value", "Replace with the overlay value"],
          );
          if (choice === undefined) return undefined;
          return choice.startsWith("Replace") ? "replace" : "keep";
        },
        removeOrphan: async (item) =>
          ui.confirm("Orphaned overlay entry", `${item.file} \`${item.keyPath}\`: ${item.reason}. Remove the value?`),
        copyGlobalSources: async (sources) =>
          ui.confirm(
            "Copy global KB sources?",
            "Your global ~/.pi/dashboard/knowledge_base.json sources would be hidden by the project file. Copy them into the committed project file? Teammates may not resolve personal sources.\n" +
              sources.map((s) => `- ${s.kind} ${s.ref}${s.local ? " (local path)" : ""}`).join("\n"),
          ),
      },
    });
    out.push("", ...formatApply(result));
  } else {
    out.push("", "Overlay: up to date — every entry unchanged.");
  }

  out.push("", jar.text);

  if (legacyCount) {
    out.push("", `Legacy Claude Code files: ${inv.generated.length} unmodified generated, ${inv.other.length} other (hand-written, modified or links).`);
    const warning = oldTemplateWarning(root, fs);
    const intro =
      "These files are usually untracked (gitignored), so deletion is NOT recoverable from git." + (warning ? `\n${warning}` : "");
    const groups: [string, string[]][] = [
      ["unmodified generated legacy files", inv.generated],
      ["other legacy files (hand-written, modified or links)", inv.other],
    ];
    for (const [label, files] of groups) {
      if (!files.length) continue;
      const shown = files.slice(0, 40).join("\n") + (files.length > 40 ? `\n… and ${files.length - 40} more` : "");
      const ok = await ui.confirm(`Delete ${files.length} ${label}?`, `${intro}\n\n${shown}`);
      if (!ok) {
        out.push(`Kept ${files.length} ${label}:`, ...files.map((f) => `  - ${f}`));
        continue;
      }
      const r = deleteLegacy(root, files, fs);
      out.push(`Deleted ${r.deleted.length} ${label}:`, ...r.deleted.map((f) => `  - ${f}`));
      if (r.failed.length) out.push(`Could not delete ${r.failed.length}:`, ...r.failed.map((f) => `  - ${f.path}: ${f.reason}`));
    }
  }

  out.push("", `Commit the overlay files: ${COMMIT_FILES.join(", ")}.`);
  return out.join("\n");
}
