# scripts/

| File | Purpose |
|---|---|
| `check-tag-version.mjs` | Release guard: tag `v<semver>` (arg or `GITHUB_REF_NAME`) must equal `package.json` version, else exit 1 naming both. Called by `.github/workflows/release.yml`. |
