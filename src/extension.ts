/**
 * pi extension entry: registers `/judo-init`, `/judo-doctor` and the `tool_call` command guard.
 * Thin adapters over the pure modules; everything is inactive outside JUDO projects.
 */
import nodeFs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { findProjectRoot, type Fs, modelFiles, readProperties, realFs } from "./detect.ts";
import { runJudoDoctor, type Supported } from "./doctor.ts";
import { classifyCall, type GuardFacts } from "./guard.ts";
import { type InitUI, runJudoInit } from "./init.ts";

export const GUARDED_TOOLS = new Set(["bash", "read", "write", "edit", "grep"]);

interface PackageInfo {
  version: string;
  supported: Supported;
}

function readPackageInfo(): PackageInfo {
  const pkgPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "package.json");
  const pkg = JSON.parse(nodeFs.readFileSync(pkgPath, "utf8")) as { version: string; judo: { supported: Supported } };
  return { version: pkg.version, supported: pkg.judo.supported };
}

export interface ExtensionDeps {
  fs?: Fs;
  pluginVersion?: string;
  supported?: Supported;
  globalKbPath?: string;
  mainCheckout?: (root: string) => string | null;
  env?: NodeJS.ProcessEnv;
}

/** Facts the guard needs; reads project files, so errors here fail closed. */
export function gatherFacts(root: string, cwd: string, fs: Fs): GuardFacts {
  readProperties(root, fs);
  const models = modelFiles(root, fs);
  return {
    root,
    cwd,
    hasMvnw: fs.existsSync(path.join(root, "mvnw")),
    hasPnpmw: fs.existsSync(path.join(root, "pnpmw")),
    modelFile: models.length ? `model/${models[0]}` : "model/<Name>.model",
  };
}

type Ctx = { cwd: string; hasUI: boolean; ui: { confirm(t: string, m: string): Promise<boolean>; select(t: string, o: string[]): Promise<string | undefined> } };

export function createExtension(deps: ExtensionDeps = {}): (pi: ExtensionAPI) => void {
  return (pi: ExtensionAPI): void => {
    const fs = deps.fs ?? realFs;
    let info: PackageInfo | null = null;
    const pkg = (): PackageInfo => {
      info ??= deps.pluginVersion && deps.supported ? { version: deps.pluginVersion, supported: deps.supported } : readPackageInfo();
      return info;
    };
    const roots = new Map<string, string | null>();
    const rootFor = (cwd: string, fresh: boolean): string | null => {
      if (!fresh && roots.has(cwd)) return roots.get(cwd) ?? null;
      let root: string | null = null;
      try {
        root = findProjectRoot(cwd, fs);
      } catch {
        root = null;
      }
      roots.set(cwd, root);
      return root;
    };
    const send = (customType: string, content: string): void => {
      pi.sendMessage({ customType, content, display: true });
    };

    pi.on("tool_call", async (event, ctx) => {
      if (!GUARDED_TOOLS.has(event.toolName)) return undefined;
      const root = rootFor(ctx.cwd, false);
      if (!root) return undefined;
      try {
        const facts = gatherFacts(root, ctx.cwd, fs);
        const decision = classifyCall({ toolName: event.toolName, input: event.input as Record<string, unknown> }, facts);
        if (decision.action === "allow") return undefined;
        if (decision.action === "block") return { block: true, reason: decision.reason };
        if (!ctx.hasUI) {
          return { block: true, reason: `${decision.reason} Blocked: it needs user consent and this session has no UI to ask.` };
        }
        const ok = await ctx.ui.confirm("JUDO: destructive operation", `${decision.reason}\n\nAllow it?`);
        return ok ? undefined : { block: true, reason: `${decision.reason} Blocked: the user declined.` };
      } catch (e) {
        return { block: true, reason: `JUDO guard error: ${(e as Error).message}` };
      }
    });

    pi.registerCommand("judo-init", {
      description: "Adopt this JUDO application project into the plugin-managed agent setup (overlay, legacy cleanup)",
      handler: async (_args, ctx) => {
        const c = ctx as unknown as Ctx;
        rootFor(c.cwd, true);
        const ui: InitUI = { hasUI: c.hasUI, confirm: (t, m) => c.ui.confirm(t, m), select: (t, o) => c.ui.select(t, o) };
        const text = await runJudoInit({
          cwd: c.cwd,
          ui,
          pluginVersion: pkg().version,
          fs,
          globalKbPath: deps.globalKbPath,
          mainCheckout: deps.mainCheckout,
        });
        send("judo-init", text);
      },
    });

    pi.registerCommand("judo-doctor", {
      description: "Read-only health report of this JUDO project's agent setup",
      handler: async (_args, ctx) => {
        const c = ctx as unknown as Ctx;
        rootFor(c.cwd, true);
        const text = runJudoDoctor(c.cwd, {
          pluginVersion: pkg().version,
          supported: pkg().supported,
          fs,
          globalKbPath: deps.globalKbPath,
          mainCheckout: deps.mainCheckout,
          env: deps.env,
        });
        send("judo-doctor", text);
      },
    });
  };
}

export default createExtension();
