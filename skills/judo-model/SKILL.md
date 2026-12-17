---
name: judo-model
description: "JUDO application projects only. Read and change a JUDO ESM model through judo-cli (query, graphql, create, update, delete, validate, save, discard, merge). Use on \"change the model\", \"add an entity\", \"add a field\", \"query the JUDO model\", \"judo-cli\", \"model/<Name>.model\"."
---

# JUDO model work through judo-cli

The model of a JUDO application lives in `model/<Name>.model` (EMF XMI). Agents never read or edit
that file directly; every read and every change goes through judo-cli.

## JUDO rules (always)

- Never read or edit `model/*.model` content directly (no `cat`, `grep`, `sed`, `read`, `edit` on it); use judo-cli: `java -jar target/judo-cli.jar -m model/<Name>.model ...`.
- Never hand-edit generated files unless they are listed in `.generator-ignore`; change the model or a customization point instead.
- Build with `./judo.sh`, or with `./mvnw` when the project has it and `mvnd` otherwise; never bare `mvn`.
- Use `./pnpmw` when the project has it (never bare `npm`, `npx` or `pnpm` there).
- Destructive `./judo.sh` operations (`prune`, `clean`, `import`, `schema-upgrade`, `ignore-checksum`, `-i`) need the user's consent.
- Look up JUDO patterns in the knowledge base (judo-blueprint, `kb_search` / `kb_get`) before inventing one.

## Running judo-cli

```bash
CLI="java -jar target/judo-cli.jar -m model/<Name>.model"
$CLI --help                       # commands
$CLI <command> --help             # options of one command
```

judo-cli runs a daemon per model (sessions in `~/.judo/sessions/`); the first command starts it,
`$CLI server status` / `$CLI server stop --force` manage it.

### Read

```bash
$CLI query esm EntityType --select fqn,name --limit 20
$CLI graphql '{ esm { entitytypes(where: {name: {eq: "Address"}}) { items { fqn } } } }'
$CLI graphql '{ trace { forward(fqn: "...", sourceModel: "esm", targetModel: "psm") { derivedElements { fqn } } } }'
```

GraphQL connections use `items` and `totalCount`; filters are `where: {field: {eq: "value"}}`.

### Change

Every edit is one transaction: on an error nothing changes. Try it first with `--dry-run`.

```bash
$CLI create --dry-run -t EntityType -n Invoice --ns "<model>::entities"
$CLI create -t DataMember --ns "<toFqn>" --schema      # valid fields and values
$CLI update "<fqn>" --set documentation="..."
$CLI delete "<fqn>" --dry-run
$CLI status                                             # unsaved edits
$CLI validate --skip esm2ui,transform                   # quick check while iterating
$CLI save                                               # write the edits into model/<Name>.model
$CLI discard --force                                    # drop unsaved edits
```

`<fqn>` is a fully qualified name, `id:<xmi:id>` or a unique short name (`Customer.email`). A
rejected command prints `error`, `valid`, `fix` and `why` lines and exits 2: follow the `fix` line.
Run the full `validate` only before finishing; it takes minutes on a large model.

### One writer per model: copy and merge

Never edit one model from two processes at once. For parallel work give each worker a copy
outside `model/`, edit and `save` the copy, then merge it back with a common ancestor:

```bash
cp model/<Name>.model /tmp/worker-a.model
git show HEAD:model/<Name>.model > /tmp/base.model
java -jar target/judo-cli.jar -m model/<Name>.model merge /tmp/worker-a.model --base /tmp/base.model --dry-run
java -jar target/judo-cli.jar -m model/<Name>.model merge /tmp/worker-a.model --base /tmp/base.model --take <key>
java -jar target/judo-cli.jar -m model/<Name>.model save
```

Resolve each conflict with its printed `fix` line (or `--take <key>`) until `conflicts 0`. judo-cli
never runs git; committing is the user's job.

## After a model change

1. `save` the model.
2. Regenerate: `./judo.sh generate`.
3. Build: `./judo.sh build` (or `./mvnw` / `mvnd` with the project's flags).

`./judo.sh generate` runs a Maven `clean` at the root, which deletes `target/` and with it
`target/judo-cli.jar`. Before the next judo-cli call restore only the jar (`<v>` is
`judo-model-cli-version` from `judo-version.properties`, `<mvn>` is `./mvnw` or `mvnd`):

```bash
<mvn> -q -N dependency:copy -Dartifact=hu.blackbelt.judo.runtime:judo-model-cli:<v>:jar:standalone -DoutputDirectory=target -Dmdep.overWriteReleases=true && mv target/judo-model-cli-<v>-standalone.jar target/judo-cli.jar
```

Do not use `./judo.sh generate-root` to get the jar back: on older templates it recreates legacy
generated files.
