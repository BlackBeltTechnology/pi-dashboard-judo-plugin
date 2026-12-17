/**
 * The JUDO command guard as a pure function: `(tool call, project facts) -> decision`.
 *
 * Bash commands are tokenized by `shell.ts`; rules match the executable by basename after
 * environment assignments and wrapper prefixes. A guardrail for agents, not a sandbox.
 */
import path from "node:path";
import { basename, effectiveArgv, type SimpleCommand, ShellSyntaxError, tokenize } from "./shell.ts";

export interface GuardFacts {
  /** Absolute JUDO project root. */
  root: string;
  /** Absolute working folder of the tool call. */
  cwd: string;
  hasMvnw: boolean;
  hasPnpmw: boolean;
  /** Model file relative to the root, e.g. `model/App.model` (for the judo-cli hint). */
  modelFile: string;
}

export interface ToolCall {
  toolName: string;
  input: Record<string, unknown>;
}

export type GuardDecision =
  | { action: "allow" }
  | { action: "block"; reason: string }
  | { action: "consent"; reason: string };

const ALLOW: GuardDecision = { action: "allow" };

const READERS = new Set([
  "cat", "head", "tail", "less", "more", "sed", "awk", "gawk", "grep", "egrep", "fgrep", "rg",
  "xxd", "od", "strings", "python", "python3", "node", "bat", "nl", "tac", "jq", "yq", "xmllint",
]);
const DANGEROUS_JUDO = new Set(["prune", "clean", "import", "schema-upgrade", "ignore-checksum"]);
const JUDO_VALUE_OPTIONS = new Set(["env", "-dn", "--dump-name", "-v", "--version", "-ma", "--maven-argument", "-o", "--options"]);
const DIFF_SUMMARY = /^--(stat|numstat|shortstat|name-only|name-status)(=.*)?$/;
const STDOUT_OPS = new Set([">", ">>", ">|", "&>", "&>>"]);
const WRITE_OPS = new Set([">", ">>", ">|", "&>", "&>>", "<>"]);

function judoCliHint(f: GuardFacts): string {
  return `java -jar target/judo-cli.jar -m ${f.modelFile} query`;
}

function modelBlock(f: GuardFacts, what: string): GuardDecision {
  return {
    action: "block",
    reason:
      `JUDO guard: ${what} is not allowed — never read or change model content directly. ` +
      `Use judo-cli instead, for example \`${judoCliHint(f)}\` (also \`graphql\`, \`create\`, \`update\`, \`delete\`, \`validate\`, \`save\`).`,
  };
}

class Paths {
  readonly f: GuardFacts;
  readonly modelDir: string;
  constructor(f: GuardFacts) {
    this.f = f;
    this.modelDir = path.join(f.root, "model");
  }
  private usable(a: string): boolean {
    return a.length > 0 && !a.startsWith("-") && !a.includes("$(…)") && !a.includes("`…`");
  }
  inModelDir(a: string): boolean {
    if (!this.usable(a)) return false;
    const abs = path.resolve(this.f.cwd, a);
    return abs === this.modelDir || abs.startsWith(this.modelDir + path.sep);
  }
  isModelArg(a: string): boolean {
    return this.usable(a) && (a.endsWith(".model") || this.inModelDir(a));
  }
}

function operands(args: string[]): string[] {
  const out: string[] = [];
  let ended = false;
  for (const a of args) {
    if (!ended && a === "--") ended = true;
    else if (ended || !a.startsWith("-")) out.push(a);
  }
  return out;
}

function isJudoCli(argv: string[]): boolean {
  if (basename(argv[0]) !== "java") return false;
  const j = argv.indexOf("-jar");
  return j > 0 && j + 1 < argv.length && basename(argv[j + 1]) === "judo-cli.jar";
}

function checkGit(argv: string[], cmd: SimpleCommand, p: Paths, f: GuardFacts): GuardDecision {
  let i = 1;
  while (i < argv.length && argv[i].startsWith("-")) {
    if (argv[i] === "-C" || argv[i] === "-c") i++;
    i++;
  }
  const sub = argv[i];
  const rest = argv.slice(i + 1);
  const modelArgs = rest.filter((a) => p.isModelArg(a));
  const blob = (a: string): boolean => /^[^-][^:]*:.+\.model$/.test(a) || /^:.+\.model$/.test(a);
  switch (sub) {
    case "diff":
      if (modelArgs.length && !rest.some((a) => DIFF_SUMMARY.test(a))) return modelBlock(f, "`git diff` of a model file");
      return ALLOW;
    case "log":
      if (modelArgs.length && rest.some((a) => a === "-p" || a === "-u" || a === "--patch" || a.startsWith("--patch-with"))) {
        return modelBlock(f, "`git log -p` of a model file");
      }
      return ALLOW;
    case "grep":
      return modelArgs.length ? modelBlock(f, "`git grep` in model files") : ALLOW;
    case "show":
    case "cat-file": {
      if (!rest.some(blob)) return ALLOW;
      const out = cmd.redirects.find((r) => STDOUT_OPS.has(r.op) && (r.fd === null || r.fd === 1));
      if (out && !p.inModelDir(out.target)) return ALLOW;
      return modelBlock(f, `\`git ${sub}\` of a model blob without redirecting its output to a file outside model/`);
    }
    default:
      return ALLOW;
  }
}

function checkJudoSh(argv: string[]): GuardDecision {
  const hits: string[] = [];
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (JUDO_VALUE_OPTIONS.has(a)) {
      i++;
      continue;
    }
    if (DANGEROUS_JUDO.has(a) || a === "-i" || a === "--ignore-checksum") hits.push(a);
  }
  if (!hits.length) return ALLOW;
  return {
    action: "consent",
    reason: `\`${argv.join(" ")}\` runs a destructive judo.sh operation (${hits.join(", ")}) and needs the user's consent.`,
  };
}

function checkCommand(cmd: SimpleCommand, f: GuardFacts, p: Paths): GuardDecision {
  const argv = effectiveArgv(cmd.argv);
  if (argv.length && isJudoCli(argv)) return ALLOW;

  for (const r of cmd.redirects) {
    if ((WRITE_OPS.has(r.op) || (r.op === ">&" && !/^\d+$/.test(r.target))) && p.inModelDir(r.target)) {
      return modelBlock(f, "redirecting output into model/");
    }
    if (r.op === "<" && p.isModelArg(r.target)) return modelBlock(f, "reading a model file through input redirection");
  }
  if (!argv.length) return ALLOW;

  const exe = basename(argv[0]);
  const args = argv.slice(1);

  if (exe === "mvn") {
    const rest = args.join(" ");
    return {
      action: "block",
      reason: f.hasMvnw
        ? `JUDO guard: bare \`mvn\` is not allowed in this JUDO project. Use the project wrapper: \`./mvnw${rest ? ` ${rest}` : ""}\`.`
        : `JUDO guard: bare \`mvn\` is not allowed in this JUDO project. Use \`mvnd${rest ? ` ${rest}` : ""}\` or \`./judo.sh build\`.`,
    };
  }
  if (f.hasPnpmw && (exe === "npm" || exe === "npx" || exe === "pnpm")) {
    return {
      action: "block",
      reason: `JUDO guard: this JUDO project has a pnpm wrapper; use \`./pnpmw${args.length ? ` ${args.join(" ")}` : ""}\` instead of \`${exe}\`.`,
    };
  }
  if (exe === "judo.sh") return checkJudoSh(argv);
  if (exe === "git") return checkGit(argv, cmd, p, f);
  if (READERS.has(exe) && args.some((a) => p.isModelArg(a))) return modelBlock(f, `\`${exe}\` on model content`);
  if (exe === "mv") {
    const ops = operands(args);
    const t = args.indexOf("-t");
    if (ops.some((a) => p.inModelDir(a)) || (t >= 0 && p.inModelDir(args[t + 1] ?? ""))) return modelBlock(f, "`mv` into or out of model/");
  }
  if (exe === "cp") {
    const t = args.indexOf("-t");
    const ops = operands(args);
    const dest = t >= 0 ? args[t + 1] ?? "" : ops[ops.length - 1] ?? "";
    if (ops.length >= 2 || t >= 0) {
      if (p.inModelDir(dest)) return modelBlock(f, "`cp` into model/");
    }
  }
  if (exe === "tee" && operands(args).some((a) => p.inModelDir(a))) return modelBlock(f, "`tee` into model/");
  return ALLOW;
}

function globMatchesModel(glob: string): boolean {
  return /\.model(\b|$)/.test(glob) || /[{,]model[,}]/.test(glob);
}

function checkBash(command: string, f: GuardFacts): GuardDecision {
  let cmds: SimpleCommand[];
  try {
    cmds = tokenize(command);
  } catch (e) {
    if (e instanceof ShellSyntaxError) {
      return {
        action: "block",
        reason: `JUDO guard: could not parse this command (${e.message}). Use a plain command with balanced quotes.`,
      };
    }
    throw e;
  }
  const p = new Paths(f);
  let consent: GuardDecision | null = null;
  for (const cmd of cmds) {
    const d = checkCommand(cmd, f, p);
    if (d.action === "block") return d;
    if (d.action === "consent" && !consent) consent = d;
  }
  return consent ?? ALLOW;
}

/** Decide one tool call in a JUDO project. */
export function classifyCall(call: ToolCall, f: GuardFacts): GuardDecision {
  const input = call.input ?? {};
  const str = (k: string): string | undefined => (typeof input[k] === "string" ? (input[k] as string) : undefined);
  switch (call.toolName) {
    case "bash": {
      const command = str("command");
      return command === undefined ? ALLOW : checkBash(command, f);
    }
    case "read":
    case "write":
    case "edit": {
      const file = str("path") ?? str("file_path");
      if (file && file.endsWith(".model")) return modelBlock(f, `the \`${call.toolName}\` tool on a model file`);
      return ALLOW;
    }
    case "grep": {
      const p = new Paths(f);
      const target = str("path");
      const glob = str("glob");
      if (target !== undefined && (target.endsWith(".model") || p.inModelDir(target))) return modelBlock(f, "the `grep` tool on model files");
      if (glob !== undefined && globMatchesModel(glob)) return modelBlock(f, "the `grep` tool on model files");
      if (target === undefined && p.inModelDir(".")) return modelBlock(f, "the `grep` tool inside model/");
      return ALLOW;
    }
    default:
      return ALLOW;
  }
}
