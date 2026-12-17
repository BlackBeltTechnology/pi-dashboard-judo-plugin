# judo-agent-content Specification

## Purpose
The JUDO skills and subagents the plugin ships, written for pi from scratch, and the rules every one of them follows when working in a JUDO application project.

## Requirements

### Requirement: Shipped skills
The package SHALL ship the skills `judo-model` (model work through judo-cli), `judo-backend` (backend customization points, `.generator-ignore` ownership, integration tests) and `judo-frontend` (generated React frontend customization and tests), each with a `SKILL.md` whose description names its trigger phrases and states that it applies to JUDO application projects only.

#### Scenario: judo-model covers the CLI workflow
- **WHEN** `skills/judo-model/SKILL.md` is read
- **THEN** it shows `java -jar target/judo-cli.jar -m model/<Name>.model`, the commands `query`, `graphql`, `create`, `update`, `delete`, `validate`, `save`, `discard`, `merge`, the one-writer-per-model rule with the copy-and-merge workflow, and `./judo.sh generate` plus a build after a model change

#### Scenario: judo-cli after generate
- **WHEN** `skills/judo-model/SKILL.md` is read
- **THEN** it states that `./judo.sh generate` cleans `target/` and removes `target/judo-cli.jar`, and gives the jar-only restore command defined by `judo-init` to run before the next judo-cli call, never `./judo.sh generate-root` for this purpose

#### Scenario: Skills are listed
- **WHEN** the package is installed at user scope and a session starts
- **THEN** `judo-model`, `judo-backend` and `judo-frontend` appear in the session's skill list with JUDO-only descriptions

### Requirement: Shipped subagents
The package SHALL ship two self-contained subagent definitions in `agents/` (subagent sessions do not load skills): `judo-modeler`, which researches and changes the model through judo-cli with the full `judo-model` workflow in its own prompt, and `judo-verifier`, which runs the build and tests once with output captured to a log, checks acceptance criteria and reports gaps as tasks without editing source files.

#### Scenario: Subagents resolve from the package
- **WHEN** the package is installed at user scope and an agent spawns subagent type `judo-modeler`
- **THEN** the definition is loaded from the package's `agents/judo-modeler.md`

#### Scenario: Project override wins
- **WHEN** the project has its own `.pi/agents/judo-modeler.md`
- **THEN** the project's definition is used instead of the package's

### Requirement: Knowledge base use in subagents
`judo-modeler` SHALL look up patterns in judo-blueprint through the knowledge base when KB tools are available, and SHALL continue without them otherwise.

#### Scenario: No KB tools
- **WHEN** `judo-modeler` runs in a session where `kb_search` is not available
- **THEN** its prompt tells it to continue without the knowledge base and say so in its result

### Requirement: Subagent tool lists
Each shipped subagent SHALL declare `tools` as a YAML list: `judo-modeler` SHALL include `bash`, `read`, `kb_search` and `kb_get`; `judo-verifier` SHALL include neither `write` nor `edit`.

#### Scenario: Tool lists
- **WHEN** the agent files' frontmatter is parsed as YAML
- **THEN** `tools` is a list in both, `judo-modeler` lists `kb_search` and `kb_get`, and `judo-verifier` lists neither `write` nor `edit`

### Requirement: Shared content rules
Every shipped skill and subagent SHALL state these rules: never read or edit `model/*.model` content directly, use judo-cli; never hand-edit generated files unless they are listed in `.generator-ignore`; build with `./judo.sh`, or `./mvnw` when the project has it and `mvnd` otherwise, never bare `mvn`; use `./pnpmw` when the project has it; destructive `./judo.sh` operations need the user's consent; look up JUDO patterns in the knowledge base before inventing one.

#### Scenario: Shared rules present
- **WHEN** any `skills/*/SKILL.md` or `agents/*.md` is read
- **THEN** it states each of the shared rules

### Requirement: No Claude Code references
No shipped file SHALL reference Claude Code tools, hooks or `.claude/` paths, and `judo-verifier` SHALL never run destructive `./judo.sh` operations.

#### Scenario: Content lint
- **WHEN** the content check runs over `skills/**` and `agents/**`
- **THEN** no file contains `.claude/`, `PostToolUse` or `CLAUDE.md`, and `judo-verifier` forbids destructive `./judo.sh` operations
