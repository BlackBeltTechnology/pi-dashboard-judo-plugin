/**
 * A small, quote- and heredoc-aware bash tokenizer for the command guard.
 *
 * `tokenize(command)` returns a flat list of simple commands (argv after quote removal plus
 * redirections). It splits on `&&`, `||`, `;`, `|`, `|&`, `&`, newlines and subshell parentheses
 * outside quotes and heredoc bodies. Nested commands are tokenized recursively and appended:
 * `$(...)` and backticks (also inside double quotes), `<(...)` / `>(...)`, the `-c` string of
 * `bash`/`sh`/`zsh` (combined short flags such as `-lc` included) and their script operand
 * (`bash judo.sh prune` yields `judo.sh prune`). Quoted text and heredoc bodies are data.
 *
 * It is a guardrail, not a full shell: anything it cannot parse throws `ShellSyntaxError`.
 */

export interface Redirect {
  /** `>`, `>>`, `>|`, `&>`, `&>>`, `>&`, `<`, `<<`, `<<-`, `<<<`, `<&`, `<>` */
  op: string;
  /** Explicit file descriptor (`2>`), or `null`. */
  fd: number | null;
  target: string;
}

export interface SimpleCommand {
  argv: string[];
  redirects: Redirect[];
}

export class ShellSyntaxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShellSyntaxError";
  }
}

const MAX_DEPTH = 16;
const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh"]);
const PREFIXES = new Set(["env", "command", "time", "nohup", "exec", "builtin", "{", "!", "then", "do", "else", "if", "while", "until"]);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*(\[[^\]]*\])?\+?=/;

export function basename(p: string): string {
  const i = p.lastIndexOf("/");
  return i >= 0 ? p.slice(i + 1) : p;
}

/**
 * argv with leading environment assignments and the wrapper prefixes `env`, `command`, `time`,
 * `nohup` (and `exec`, `builtin`, `{`, `!`, compound keywords) removed. `command -v x` is a
 * lookup, not an execution, and yields `[]`.
 */
export function effectiveArgv(argv: string[]): string[] {
  let i = 0;
  for (;;) {
    while (i < argv.length && ASSIGNMENT.test(argv[i])) i++;
    if (i >= argv.length) return [];
    const word = argv[i];
    if (!PREFIXES.has(word)) return argv.slice(i);
    i++;
    if (word === "env") {
      while (i < argv.length && argv[i].startsWith("-")) {
        const opt = argv[i++];
        if ((opt === "-u" || opt === "-C" || opt === "-S") && i < argv.length) i++;
      }
    } else if (word === "command") {
      while (i < argv.length && argv[i].startsWith("-")) {
        if (argv[i] === "-v" || argv[i] === "-V") return [];
        i++;
      }
    } else if (word === "time") {
      while (i < argv.length && argv[i].startsWith("-")) i++;
    }
  }
}

class Scanner {
  readonly src: string;
  pos = 0;
  readonly out: SimpleCommand[];
  readonly depth: number;

  constructor(src: string, out: SimpleCommand[], depth: number) {
    if (depth > MAX_DEPTH) throw new ShellSyntaxError("commands nested too deeply");
    this.src = src;
    this.out = out;
    this.depth = depth;
  }

  private fail(msg: string): never {
    throw new ShellSyntaxError(msg);
  }

  /** Parse until end of input, or until the unmatched `)` when `closing`. */
  parse(closing: boolean): void {
    const src = this.src;
    let cmd: SimpleCommand = { argv: [], redirects: [] };
    let word: string | null = null;
    let pending: { op: string; fd: number | null } | null = null;
    let heredocWanted: { strip: boolean; fd: number | null; op: string } | null = null;
    let heredocs: { delim: string; strip: boolean }[] = [];
    let parens = 0;

    const endWord = (): void => {
      if (word === null) return;
      if (heredocWanted) {
        heredocs.push({ delim: word, strip: heredocWanted.strip });
        cmd.redirects.push({ op: heredocWanted.op, fd: heredocWanted.fd, target: word });
        heredocWanted = null;
      } else if (pending) {
        cmd.redirects.push({ op: pending.op, fd: pending.fd, target: word });
        pending = null;
      } else {
        cmd.argv.push(word);
      }
      word = null;
    };
    const endCmd = (): void => {
      endWord();
      if (pending || heredocWanted) this.fail("redirection without a target");
      if (cmd.argv.length || cmd.redirects.length) this.out.push(cmd);
      cmd = { argv: [], redirects: [] };
    };
    const readHeredocs = (): void => {
      for (const hd of heredocs) {
        for (;;) {
          if (this.pos >= src.length) break;
          const nl = src.indexOf("\n", this.pos);
          const line = src.slice(this.pos, nl === -1 ? src.length : nl);
          this.pos = nl === -1 ? src.length : nl + 1;
          if ((hd.strip ? line.replace(/^\t+/, "") : line) === hd.delim) break;
        }
      }
      heredocs = [];
    };

    while (this.pos < src.length) {
      const c = src[this.pos];
      const next = src[this.pos + 1];
      if (c === " " || c === "\t" || c === "\r") {
        endWord();
        this.pos++;
      } else if (c === "\n") {
        endCmd();
        this.pos++;
        if (heredocs.length) readHeredocs();
      } else if (c === "#" && word === null) {
        while (this.pos < src.length && src[this.pos] !== "\n") this.pos++;
      } else if (c === ";") {
        endCmd();
        this.pos += next === ";" ? 2 : 1;
      } else if (c === "&") {
        if (next === "&") {
          endCmd();
          this.pos += 2;
        } else if (next === ">") {
          endWord();
          const append = src[this.pos + 2] === ">";
          pending = { op: append ? "&>>" : "&>", fd: null };
          this.pos += append ? 3 : 2;
        } else {
          endCmd();
          this.pos++;
        }
      } else if (c === "|") {
        endCmd();
        this.pos += next === "|" || next === "&" ? 2 : 1;
      } else if (c === "(") {
        endCmd();
        parens++;
        this.pos++;
      } else if (c === ")") {
        if (parens > 0) {
          endCmd();
          parens--;
          this.pos++;
        } else if (closing) {
          endCmd();
          if (heredocs.length) this.fail("unterminated heredoc");
          this.pos++;
          return;
        } else {
          this.fail("unbalanced parenthesis");
        }
      } else if (c === "<" || c === ">") {
        if (next === "(") {
          // process substitution <(...) / >(...)
          this.pos += 2;
          this.sub();
          word = `${word ?? ""}${c}(…)`;
          continue;
        }
        let fd: number | null = null;
        if (word !== null && /^\d+$/.test(word)) {
          fd = Number(word);
          word = null;
        } else {
          endWord();
        }
        if (pending || heredocWanted) this.fail("redirection without a target");
        let op: string;
        if (c === ">") {
          op = next === ">" ? ">>" : next === "|" ? ">|" : next === "&" ? ">&" : ">";
        } else if (next === "<") {
          op = src[this.pos + 2] === "<" ? "<<<" : src[this.pos + 2] === "-" ? "<<-" : "<<";
        } else {
          op = next === "&" ? "<&" : next === ">" ? "<>" : "<";
        }
        this.pos += op.length;
        if (op === "<<" || op === "<<-") heredocWanted = { strip: op === "<<-", fd, op };
        else pending = { op, fd };
      } else if (c === "\\") {
        if (next === "\n") this.pos += 2;
        else {
          if (next === undefined) this.fail("trailing backslash");
          word = (word ?? "") + next;
          this.pos += 2;
        }
      } else if (c === "'") {
        const end = src.indexOf("'", this.pos + 1);
        if (end === -1) this.fail("unbalanced single quote");
        word = (word ?? "") + src.slice(this.pos + 1, end);
        this.pos = end + 1;
      } else if (c === '"') {
        word = (word ?? "") + this.doubleQuoted();
      } else if (c === "`") {
        this.backtick();
        word = `${word ?? ""}\`…\``;
      } else if (c === "$") {
        word = (word ?? "") + this.dollar();
      } else {
        word = (word ?? "") + c;
        this.pos++;
      }
    }
    if (closing) this.fail("unterminated $(");
    if (parens > 0) this.fail("unbalanced parenthesis");
    endCmd();
  }

  /** `$...` at `pos`; returns the text to append to the current word. */
  private dollar(): string {
    const src = this.src;
    const next = src[this.pos + 1];
    if (next === "(" && src[this.pos + 2] === "(") {
      // arithmetic $(( ... ))
      let depth = 0;
      let i = this.pos + 1;
      for (; i < src.length; i++) {
        if (src[i] === "(") depth++;
        else if (src[i] === ")") {
          depth--;
          if (depth === 0) break;
        }
      }
      if (i >= src.length) this.fail("unterminated $((");
      this.pos = i + 1;
      return "$((…))";
    }
    if (next === "(") {
      this.pos += 2;
      this.sub();
      return "$(…)";
    }
    if (next === "'") {
      let i = this.pos + 2;
      let text = "";
      for (; i < src.length && src[i] !== "'"; i++) {
        if (src[i] === "\\" && i + 1 < src.length) {
          i++;
          text += src[i] === "n" ? "\n" : src[i] === "t" ? "\t" : src[i];
        } else text += src[i];
      }
      if (i >= src.length) this.fail("unbalanced $' quote");
      this.pos = i + 1;
      return text;
    }
    this.pos++;
    return "$";
  }

  /** Nested command list after `$(` / `<(` until its `)`. */
  private sub(): void {
    const inner = new Scanner(this.src, this.out, this.depth + 1);
    inner.pos = this.pos;
    inner.parse(true);
    this.pos = inner.pos;
  }

  private backtick(): void {
    const src = this.src;
    let i = this.pos + 1;
    let body = "";
    for (; i < src.length && src[i] !== "`"; i++) {
      if (src[i] === "\\" && (src[i + 1] === "`" || src[i + 1] === "\\" || src[i + 1] === "$")) {
        i++;
      }
      body += src[i];
    }
    if (i >= src.length) this.fail("unbalanced backtick");
    this.pos = i + 1;
    new Scanner(body, this.out, this.depth + 1).parse(false);
  }

  /** Double-quoted string at `pos`; nested substitutions are tokenized. */
  private doubleQuoted(): string {
    const src = this.src;
    this.pos++;
    let text = "";
    while (this.pos < src.length) {
      const c = src[this.pos];
      if (c === '"') {
        this.pos++;
        return text;
      }
      if (c === "\\") {
        const n = src[this.pos + 1];
        if (n === "\n") this.pos += 2;
        else if (n === "$" || n === "`" || n === '"' || n === "\\") {
          text += n;
          this.pos += 2;
        } else {
          text += c;
          this.pos++;
        }
      } else if (c === "`") {
        this.backtick();
        text += "`…`";
      } else if (c === "$" && (src[this.pos + 1] === "(")) {
        text += this.dollar();
      } else {
        text += c;
        this.pos++;
      }
    }
    this.fail("unbalanced double quote");
  }
}

/** Commands hidden in `bash`/`sh`/`zsh` invocations: the `-c` string or the script operand. */
function shellNested(cmd: SimpleCommand, depth: number): SimpleCommand[] {
  const argv = effectiveArgv(cmd.argv);
  if (argv.length === 0 || !SHELLS.has(basename(argv[0]))) return [];
  let cflag = false;
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") {
      const op = argv[i + 1];
      if (op === undefined) return [];
      return cflag ? tokenizeAt(op, depth + 1) : [{ argv: argv.slice(i + 1), redirects: [] }];
    }
    if (a.startsWith("--")) {
      if (a === "--rcfile" || a === "--init-file") i++;
      continue;
    }
    if (/^[-+][A-Za-z]+$/.test(a)) {
      if (a.startsWith("-") && a.includes("c")) cflag = true;
      if (a === "-o" || a === "+o" || a === "-O" || a === "+O") i++;
      continue;
    }
    return cflag ? tokenizeAt(a, depth + 1) : [{ argv: argv.slice(i), redirects: [] }];
  }
  return [];
}

function tokenizeAt(src: string, depth: number): SimpleCommand[] {
  const out: SimpleCommand[] = [];
  new Scanner(src, out, depth).parse(false);
  const extra: SimpleCommand[] = [];
  for (const cmd of out) extra.push(...shellNested(cmd, depth));
  return [...out, ...extra];
}

/** Tokenize a bash command into simple commands (nested commands included). */
export function tokenize(command: string): SimpleCommand[] {
  return tokenizeAt(command, 0);
}
