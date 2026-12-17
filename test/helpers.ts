/** Test fixtures: temp JUDO projects, git helpers and folder snapshots. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const TEMPLATE_V = "1.0.0.20261107_070118_524bb831_develop";
export const OLD_TEMPLATE_V = "1.0.0.20260903_235856_3b675ffd_develop";
export const CLI_V = "1.1.0.20261209_050755_9febb77c_develop";

const created: string[] = [];

export function tmpDir(prefix = "judo-"): string {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  created.push(d);
  return d;
}

export function write(root: string, rel: string, content: string | Buffer): string {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
  return abs;
}

export function writeJson(root: string, rel: string, value: unknown): string {
  return write(root, rel, `${JSON.stringify(value, null, 2)}\n`);
}

export function readJson(root: string, rel: string): any {
  return JSON.parse(fs.readFileSync(path.join(root, rel), "utf8"));
}

export function md5(content: string): string {
  return createHash("md5").update(content).digest("hex");
}

export interface ProjectOptions {
  dir?: string;
  template?: string | null;
  cliVersion?: string | null;
  model?: string | null;
  mvnw?: boolean;
  pnpmw?: boolean;
  jar?: boolean;
  pipeline?: Record<string, unknown> | null;
  integration?: boolean;
}

/** A minimal JUDO application project. */
export function makeProject(o: ProjectOptions = {}): string {
  const root = o.dir ?? tmpDir("judo-app-");
  const lines = ["# judo versions"];
  if (o.template !== null) lines.push(`judo-esm-fullstack-project-template-version=${o.template ?? TEMPLATE_V}`);
  if (o.cliVersion !== null) lines.push(`judo-model-cli-version=${o.cliVersion ?? CLI_V}`);
  write(root, "judo-version.properties", `${lines.join("\n")}\n`);
  if (o.model !== null) write(root, `model/${o.model ?? "App"}.model`, "<xmi/>\n");
  if (o.mvnw) write(root, "mvnw", "#!/bin/sh\n");
  if (o.pnpmw) write(root, "pnpmw", "#!/bin/sh\n");
  if (o.jar) write(root, "target/judo-cli.jar", "jar");
  if (o.pipeline !== undefined && o.pipeline !== null) writeJson(root, ".pi/openspec-pipeline.json", o.pipeline);
  if (o.integration) write(root, "application/integration-test/pom.xml", "<project/>\n");
  return root;
}

export function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@example.com",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@example.com",
    },
  });
}

export function gitInit(root: string): void {
  git(root, "init", "-q", "-b", "develop");
  git(root, "add", "-A");
  git(root, "commit", "-q", "--allow-empty", "-m", "init");
}

/** Bytes hash + mtime of every file below `root` (`.git` excluded). */
export function snapshot(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (rel: string): void => {
    const abs = path.join(root, rel);
    const st = fs.lstatSync(abs);
    if (st.isDirectory()) {
      for (const n of fs.readdirSync(abs)) if (n !== ".git") walk(rel ? `${rel}/${n}` : n);
    } else if (st.isSymbolicLink()) {
      out[rel] = `link:${fs.readlinkSync(abs)}`;
    } else {
      out[rel] = `${createHash("sha1").update(fs.readFileSync(abs)).digest("hex")}@${st.mtimeMs}`;
    }
  };
  walk("");
  return out;
}

/** A path that does not exist, for the global KB config. */
export function noGlobal(): string {
  return path.join(tmpDir("judo-global-"), "knowledge_base.json");
}

export const BASE_PIPELINE = { version: 1 };
