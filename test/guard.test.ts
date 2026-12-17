import path from "node:path";
import { describe, expect, it } from "vitest";
import { classifyCall, type GuardFacts } from "../src/guard.ts";

const ROOT = "/work/app";
const facts = (o: Partial<GuardFacts> = {}): GuardFacts => ({
  root: ROOT,
  cwd: ROOT,
  hasMvnw: true,
  hasPnpmw: false,
  modelFile: "model/App.model",
  ...o,
});
const bash = (command: string, f = facts()) => classifyCall({ toolName: "bash", input: { command } }, f);
const CLI_HINT = "java -jar target/judo-cli.jar -m model/App.model query";

describe("command splitting", () => {
  it("E12 quoted text is data", () => {
    expect(bash(`git commit -m "fix; npm install no longer needed"`).action).toBe("allow");
    expect(bash(`grep -E "mvn|npm" README.md`).action).toBe("allow");
  });

  it("E13 heredoc commit message is data", () => {
    expect(bash(`git commit -m "$(cat <<'EOF'\nfeat: x\n\nmvn test is replaced\nEOF\n)"`).action).toBe("allow");
  });

  it("E15 unbalanced quotes are blocked asking for a plain command", () => {
    const d = bash(`echo "abc`);
    expect(d.action).toBe("block");
    expect(d.action === "block" && d.reason).toContain("plain command");
  });
});

describe("E14 nested commands are found", () => {
  it.each([`bash -c "mvn test"`, `bash -lc "mvn test"`, "echo ok\nmvn test", "/usr/bin/mvn test", "FOO=1 env mvn test"])(
    "%s is blocked as bare mvn",
    (cmd) => {
      const d = bash(cmd);
      expect(d.action).toBe("block");
      expect(d.action === "block" && d.reason).toContain("./mvnw test");
    },
  );
});

describe("toolchain commands", () => {
  it("E16 bare mvn names ./mvnw with a wrapper, mvnd and ./judo.sh build without", () => {
    const withW = bash("mvn test");
    expect(withW.action === "block" && withW.reason).toContain("./mvnw test");
    const without = bash("mvn test", facts({ hasMvnw: false }));
    expect(without.action).toBe("block");
    expect(without.action === "block" && without.reason).toContain("mvnd test");
    expect(without.action === "block" && without.reason).toContain("./judo.sh build");
  });

  it("E17 npm is blocked only when pnpmw exists", () => {
    const d = bash("cd application/frontend-react/admin && npm install", facts({ hasPnpmw: true }));
    expect(d.action === "block" && d.reason).toContain("./pnpmw");
    expect(bash("npm --prefix application/frontend-custom test", facts({ hasPnpmw: false })).action).toBe("allow");
  });

  it("E18 allowed toolchain and judo-cli commands; judo.sh internals not inspected", () => {
    for (const c of [
      "./mvnw -q package",
      "mvnd -q compile",
      "./pnpmw -C application/frontend-react/admin test",
      `java -jar target/judo-cli.jar -m model/App.model graphql "$(cat query.gql)"`,
      "./judo.sh build",
    ]) {
      expect(bash(c, facts({ hasPnpmw: true })).action, c).toBe("allow");
    }
  });
});

describe("model content protection", () => {
  it("E19 content readers on model files name the judo-cli alternative", () => {
    for (const c of ["grep -n Entity model/App.model", "rg Entity model/", "cat model/App.model", "python3 x.py model/App.model"]) {
      const d = bash(c);
      expect(d.action, c).toBe("block");
      expect(d.action === "block" && d.reason).toContain(CLI_HINT);
    }
  });

  it("E20 read / write / edit tools on a model file", () => {
    for (const toolName of ["read", "write", "edit"]) {
      const d = classifyCall({ toolName, input: { path: "model/App.model" } }, facts());
      expect(d.action, toolName).toBe("block");
      expect(d.action === "block" && d.reason).toContain(CLI_HINT);
    }
  });

  it("E21 grep tool by path, glob and cwd", () => {
    const g = (input: Record<string, unknown>, f = facts()) => classifyCall({ toolName: "grep", input }, f).action;
    expect(g({ pattern: "Entity", path: "model/App.model" })).toBe("block");
    expect(g({ pattern: "Entity", glob: "*.model" })).toBe("block");
    expect(g({ pattern: "Entity" }, facts({ cwd: path.join(ROOT, "model") }))).toBe("block");
    expect(g({ pattern: "Entity", path: "application", glob: "*.java" })).toBe("allow");
  });

  it("E22 git output of model content", () => {
    expect(bash("git diff model/App.model").action).toBe("block");
    expect(bash("git diff --stat model/App.model").action).toBe("allow");
    expect(bash("git log -p model/App.model").action).toBe("block");
    expect(bash("git show HEAD:model/App.model").action).toBe("block");
    expect(bash("git show HEAD:model/App.model 2>/dev/null").action).toBe("block");
    expect(bash("git show HEAD:model/App.model > /tmp/base.model").action).toBe("allow");
  });

  it("E23 changes in model/ are blocked; a copy outside model/ is allowed", () => {
    expect(bash("cp /tmp/x.model model/App.model").action).toBe("block");
    expect(bash("mv model/App.model /tmp/a.model").action).toBe("block");
    expect(bash("echo x > model/App.model").action).toBe("block");
    expect(bash("cp model/App.model /tmp/worker-a.model").action).toBe("allow");
  });

  it("E24 listing, staging and resets are allowed", () => {
    for (const c of ["ls model/", `git add model/App.model && git commit -m "model change"`, "git restore model/App.model", "wc -c model/App.model"]) {
      expect(bash(c).action, c).toBe("allow");
    }
  });
});

describe("consent for destructive judo.sh operations", () => {
  it.each(["./judo.sh prune -y", "bash judo.sh ignore-checksum", "../judo.sh clean", "./judo.sh generate -i", "./judo.sh schema-upgrade", "./judo.sh import"])(
    "E25 %s asks consent",
    (c) => {
      expect(bash(c).action).toBe("consent");
    },
  );

  it.each(['./judo.sh build -ma "-i"', "./judo.sh env clean build", './judo.sh start -o "clean=1"'])("E26 %s does not ask", (c) => {
    expect(bash(c).action).toBe("allow");
  });
});
