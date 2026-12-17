---
name: judo-frontend
description: "JUDO application projects only. Work on the generated React frontend of a JUDO application: actor frontends under application/frontend-react, customization without editing generated code, frontend builds and tests through ./pnpmw. Use on \"change the JUDO frontend\", \"frontend-react\", \"customize a generated page\", \"run the frontend tests\"."
---

# JUDO frontend customization

The React frontend is generated from the UI model, which is derived from the ESM model. Each actor
has its own frontend under `application/frontend-react/<actor>`; `application/frontend-react/model`
creates the UI model they use.

## JUDO rules (always)

- Never read or edit `model/*.model` content directly (no `cat`, `grep`, `sed`, `read`, `edit` on it); use judo-cli: `java -jar target/judo-cli.jar -m model/<Name>.model ...`.
- Never hand-edit generated files unless they are listed in `.generator-ignore`; change the model or a customization point instead.
- Build with `./judo.sh`, or with `./mvnw` when the project has it and `mvnd` otherwise; never bare `mvn`.
- Use `./pnpmw` when the project has it (never bare `npm`, `npx` or `pnpm` there).
- Destructive `./judo.sh` operations (`prune`, `clean`, `import`, `schema-upgrade`, `ignore-checksum`, `-i`) need the user's consent.
- Look up JUDO patterns in the knowledge base (judo-blueprint, `kb_search` / `kb_get`) before inventing one.

## Changing the frontend

- Pages, tables, forms and actions come from the model: change them through judo-cli (see the
  `judo-model` skill), then regenerate with `./judo.sh generate`.
- Hand-written frontend code goes only into files the generator leaves to the project (listed in
  `.generator-ignore`) or into a separate custom frontend module if the project has one.
- Never edit generated sources to fix behaviour; the next generate overwrites them.

## Building and testing

```bash
./judo.sh build                                                   # whole application
./pnpmw -C application/frontend-react/<actor> run <script>        # one actor, when the project has pnpmw
```

Without `pnpmw` use the scripts the project documents (for example its `judo.sh` options). End-to-end
tests live in `application/e2e` when the project has that module.
