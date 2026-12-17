# command-guard Specification

## Purpose
The command guard keeps agents in a JUDO project on the project toolchain and away from raw model content and destructive operations, by checking each tool call an agent makes before it executes. It is a guardrail for agents, not a sandbox.

## Requirements

### Requirement: Scope of the guard
In a JUDO project the guard SHALL inspect every `bash`, `read`, `write`, `edit` and `grep` tool call before it runs. For bash it SHALL inspect only the command text the agent submits and SHALL NOT inspect what scripts such as `judo.sh` run internally. A blocked call SHALL not run, and the agent SHALL receive the reason and the allowed alternative.

#### Scenario: judo.sh internals are not inspected
- **WHEN** an agent runs `./judo.sh build` and `judo.sh` itself calls `mvnd`
- **THEN** the guard allows the command

### Requirement: Command splitting
The guard SHALL split a bash command into simple commands at `&&`, `||`, `;`, `|`, `&` and newlines outside quotes and heredoc bodies, SHALL skip leading environment assignments and the prefixes `env`, `command`, `time`, `nohup`, and SHALL match executables by basename. Quoted text and heredoc bodies are data, except where the nested-command rule applies. A command with unbalanced quotes SHALL be blocked with a reason asking for a plain command.

#### Scenario: Quoted text is not a command
- **WHEN** an agent runs `git commit -m "fix; npm install no longer needed"` or `grep -E "mvn|npm" README.md`
- **THEN** the command runs

#### Scenario: Heredoc commit message
- **WHEN** an agent runs `git commit -m "$(cat <<'EOF'` … `mvn test is replaced` … `EOF` `)"`
- **THEN** the command runs

### Requirement: Nested commands
The guard SHALL check as nested commands, with the same rules: the command-string argument of `bash`, `sh` or `zsh` invoked with `-c` or a combined short flag containing `c` (such as `-lc`, `-ec`); the script operand of `bash`, `sh` or `zsh` (so `bash judo.sh prune` is checked as `judo.sh prune`); and the contents of `$(...)` and backticks, also inside double quotes.

#### Scenario: Hidden commands are found
- **WHEN** an agent runs `bash -c "mvn test"`, `bash -lc "mvn test"`, `echo ok` followed by a newline and `mvn test`, or `/usr/bin/mvn test`
- **THEN** each command is blocked as a bare `mvn` call

### Requirement: Toolchain commands
The guard SHALL block bare `mvn` and name `./mvnw` (when `mvnw` exists at the project root) or `mvnd` and `./judo.sh` (otherwise). When `pnpmw` exists at the project root it SHALL block bare `npm`, `npx` and `pnpm` and name `./pnpmw`; when it does not, those commands SHALL be allowed. The guard SHALL always allow `./judo.sh`, `./mvnw`, `mvnd`, `./pnpmw` and `java -jar target/judo-cli.jar`.

#### Scenario: Bare mvn with wrapper
- **WHEN** an agent runs `mvn test` in a project with `mvnw`
- **THEN** the command is blocked with a reason naming `./mvnw test`

#### Scenario: Bare mvn without wrapper
- **WHEN** an agent runs `mvn test` in a project without `mvnw`
- **THEN** the command is blocked with a reason naming `mvnd test` and `./judo.sh build`

#### Scenario: Chained npm with pnpmw present
- **WHEN** an agent runs `cd application/frontend-react/admin && npm install` in a project with `pnpmw`
- **THEN** the command is blocked with a reason naming `./pnpmw`

#### Scenario: Project without pnpmw
- **WHEN** an agent runs `npm --prefix application/frontend-custom test` in a project without `pnpmw` (GhibliPOC)
- **THEN** the command runs

#### Scenario: Allowed commands
- **WHEN** an agent runs `./mvnw -q package`, `mvnd -q compile`, `./pnpmw -C application/frontend-react/admin test` or `java -jar target/judo-cli.jar -m model/App.model graphql "$(cat query.gql)"`
- **THEN** each command runs

### Requirement: Model content protection
In this spec `model/` means `<project root>/model/`. The guard SHALL block these forms and name judo-cli as the alternative: `read`, `write`, `edit` on a `.model` path; bash `cat`, `head`, `tail`, `less`, `more`, `sed`, `awk`, `grep`, `rg`, `xxd`, `od`, `strings`, `python`, `python3`, `node` with a `.model` path or `model/` as argument; `mv` with a source or destination in `model/`; `cp` and output redirection with a destination in `model/`.

#### Scenario: Reading the model with grep
- **WHEN** an agent runs `grep -n Entity model/App.model` or `rg Entity model/`
- **THEN** the command is blocked with a reason naming `java -jar target/judo-cli.jar -m model/App.model query`

#### Scenario: Read tool on the model
- **WHEN** an agent calls the `read` tool on `model/App.model`
- **THEN** the call is blocked with the same alternative

### Requirement: Git output of model content
The guard SHALL block `git diff` on a `.model` path unless only summary flags are given (`--stat`, `--numstat`, `--shortstat`, `--name-only`, `--name-status`), `git log -p` / `--patch` on a `.model` path, and `git show` of a `.model` blob (`<rev>:<path>.model`) unless its standard output (`>`, `>>`, `1>`, `&>`) is redirected to a path outside `model/`.

#### Scenario: Full diff of the model
- **WHEN** an agent runs `git diff model/App.model`
- **THEN** the command is blocked, while `git diff --stat model/App.model` runs

#### Scenario: Printing a model blob
- **WHEN** an agent runs `git show HEAD:model/App.model` or `git show HEAD:model/App.model 2>/dev/null`
- **THEN** the command is blocked

#### Scenario: Overwriting the model by copy
- **WHEN** an agent runs `cp /tmp/x.model model/App.model` or `mv model/App.model /tmp/a.model`
- **THEN** the command is blocked

### Requirement: grep tool on model files
The guard SHALL block the `grep` tool when its `path` is a `.model` file or inside `model/`, when its `glob` matches `*.model`, or when its `path` is omitted while the working folder is inside `model/`.

#### Scenario: grep tool by glob
- **WHEN** an agent calls the `grep` tool with pattern `Entity` and glob `*.model`
- **THEN** the call is blocked

#### Scenario: Redirection into the model folder
- **WHEN** an agent runs `echo x > model/App.model`
- **THEN** the command is blocked

### Requirement: Allowed model file operations
The guard SHALL allow listing and metadata (`ls`, `find`, `stat`, `wc`, `test`), git operations that do not print model content (`git status`, `git log` without `-p`, `git add`, `git commit`), `git restore` and `git checkout` of model files (deliberate resets; judo-cli then requires `discard --force`), and every judo-cli invocation regardless of its arguments. Commands not covered by the blocking requirements SHALL be allowed.

#### Scenario: Git staging is allowed
- **WHEN** an agent runs `git add model/App.model && git commit -m "model change"`
- **THEN** the command runs

### Requirement: Model copies for parallel work
The guard SHALL allow copying a model file to a path outside `model/` with `cp`, and `git show <rev>:<path>.model` with its output redirected to a path outside `model/`, as needed by the judo-cli parallel-work and merge workflow.

#### Scenario: Parallel-work copy and merge base
- **WHEN** an agent runs `cp model/App.model /tmp/worker-a.model` and `git show HEAD:model/App.model > /tmp/base.model`
- **THEN** both commands run

### Requirement: Consent for destructive operations
The guard SHALL ask the user before running `judo.sh` (matched by basename, in any invocation form) when one of its subcommand arguments is `prune`, `clean`, `import`, `schema-upgrade` or `ignore-checksum`, or when it has the flag `-i` or `--ignore-checksum`; values of `judo.sh` options that take an argument SHALL not be treated as subcommands or flags. It SHALL run the command only on an explicit yes. Without a UI it SHALL block these commands with a reason saying they need user consent.

#### Scenario: User approves
- **WHEN** an agent runs `./judo.sh prune -y` and the user answers yes
- **THEN** the command runs

#### Scenario: Other invocation form
- **WHEN** an agent runs `bash judo.sh ignore-checksum` or `../judo.sh clean`
- **THEN** the guard asks for consent

#### Scenario: Option value is not a subcommand
- **WHEN** an agent runs `./judo.sh build -ma "-i"`
- **THEN** the guard does not ask for consent

#### Scenario: Headless
- **WHEN** an agent runs `./judo.sh generate -i` in a session without a UI
- **THEN** the command is blocked with a reason saying it needs user consent

### Requirement: Guard errors fail closed
When the guard itself fails while checking a call in a JUDO project (for example an unreadable project file or an unexpected tokenizer error), it SHALL block the call with the reason `JUDO guard error: <message>`.

#### Scenario: Unreadable project file
- **WHEN** reading `judo-version.properties` throws a permission error while the guard checks `./mvnw test`
- **THEN** the call is blocked with a reason starting `JUDO guard error:`
