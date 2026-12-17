---
name: judo-backend
description: "JUDO application projects only. Backend work in a generated JUDO application: custom operations in application/app, SDK usage, interceptors, .generator-ignore ownership and integration tests. Use on \"implement the custom operation\", \"JUDO backend\", \"add an integration test\", \"which files can I edit in a JUDO app\"."
---

# JUDO backend customization

The backend, REST API, database schema and frontend of a JUDO application are generated from
the model. Hand-written backend code lives only in the places the generator leaves for it.

## JUDO rules (always)

- Never read or edit `model/*.model` content directly (no `cat`, `grep`, `sed`, `read`, `edit` on it); use judo-cli: `java -jar target/judo-cli.jar -m model/<Name>.model ...`.
- Never hand-edit generated files unless they are listed in `.generator-ignore`; change the model or a customization point instead.
- Build with `./judo.sh`, or with `./mvnw` when the project has it and `mvnd` otherwise; never bare `mvn`.
- Use `./pnpmw` when the project has it (never bare `npm`, `npx` or `pnpm` there).
- Destructive `./judo.sh` operations (`prune`, `clean`, `import`, `schema-upgrade`, `ignore-checksum`, `-i`) need the user's consent.
- Look up JUDO patterns in the knowledge base (judo-blueprint, `kb_search` / `kb_get`) before inventing one.

## Where code goes

| Folder | Purpose |
|---|---|
| `application/app` | Implementations of the custom operations defined in the model |
| `application/sdk` | Generated SDK API used by custom Java operations (do not edit) |
| `application/internal` | Generated technical wrappers binding custom operations (do not edit) |
| `application/interceptors` | Operation and authentication interceptors (default implementations are generated once) |
| `application/integration-test` | Integration tests, when the project has this module |

## Generated vs. owned files

- The generator rewrites every file it generates on the next `./judo.sh generate`, and deletes files
  it no longer generates.
- A file listed in `.generator-ignore` (gitignore syntax, at any level) is owned by the project:
  the generator still checksums it but never writes it. Add a path there before taking over a
  generated file, and only when no customization point fits.
- Template overrides live in `generator-overrides/`; prefer them to editing generated output.

## Workflow

1. Change the model first when the change is structural (entities, operations, relations); see the
   `judo-model` skill.
2. Regenerate (`./judo.sh generate`), then implement the custom operation in `application/app`.
3. Write or update a test first, then build and run the tests: `./judo.sh build`.
4. Integration tests run in `application/integration-test` (`./mvnw test -pl application/integration-test -am`,
   or `mvnd` without `mvnw`).
