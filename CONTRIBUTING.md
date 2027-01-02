# Contributing to Research Shelf

## Local development

Use Node.js 24, npm and Bash. Run `npm ci` from the repository root on a fresh
checkout or after the lockfile changes. Local checks use synthetic data and
mocked APIs. Leave the Site manifest and Zotero credentials out of the checkout.

Keep changes small and reviewable. Prefer a feature branch for implementation
work. Update the [README](README.md) and examples when behavior changes.

## Testing

Run `npm test` for fast feedback. For bug fixes, first reproduce the failure
with a test in `test/`. Cover observable results, including what the server
leaves unchanged after an error. For MCP changes, update
[`scripts/check.mjs`](scripts/check.mjs) to exercise the bundled Worker.

Before submitting code, run `npm run check`. It checks formatting and [module boundaries](scripts/boundaries.mjs), runs unit tests,
type-checks the Worker and tests, builds the bundle, validates the artifact and exercises MCP calls.
The build also checks dependency notices. Format changed TypeScript and
JavaScript files with the installed Prettier version. Run `npm run format:check`
to verify formatting alone. The Worker configuration excludes Node globals.
The test configuration extends it with Node types for the test runner.

Describe the checks you ran and any gaps. Keep private library contents, real
item keys, credentials and deployment identifiers out of fixtures and reports.

## Dependency notices

Review each dependency for necessity, Worker compatibility and licensing.
After updating `package.json` and `package-lock.json`, run

```sh
npm ci
npm run licenses
npm run check
```

Review and commit the manifest and lockfile changes with the regenerated
[third-party notices](THIRD_PARTY.md). The build copies the notices to `dist/`.
Use `npm run licenses:check` to check for drift without rebuilding.

The [generator](scripts/licenses.mjs) includes all locked runtime dependencies,
even if bundling removes some code. It stops on unfamiliar licenses or missing
texts. Investigate the package and upstream license before adding an exception.
Keep any fallback text under `scripts/licenses/`, scoped to the reviewed version.
For example, `@nodable/entities@3.1.0` omits its
[upstream license](https://github.com/nodable/val-parsers/blob/main/LICENSE)
from the npm package. Use the generator for all changes to `THIRD_PARTY.md`.

## Architecture decisions

Read the [ADR index](docs/adr/README.md) before proposing architectural changes.
Write a short record when a choice changes a trust boundary, a public contract
or a dependency that would be costly to replace. Routine refactors and fixes
that preserve existing decisions need no ADR.

1. Use the next four-digit number and a descriptive filename under `docs/adr/`.
   Give the record a decision title and sections for Status, Context, Decision
   and Consequences. Explain the trade-off and the alternatives considered.
2. List the record in the index as Proposed. Mark it Accepted in both places
   when adopted.
3. To replace an accepted decision, write a new ADR linking to the old one.
   Update the old status and index to say Superseded by the new record, with
   a link. Preserve the original reasoning.

## Zotero schema updates

The Worker validates explicit records offline. The generator reads
[Zotero's public schema](https://www.zotero.org/support/dev/web_api/v3/types_and_fields)
from standard input and keeps only field names, title mappings and creator roles.
To refresh intentionally, use a fresh or cached copy of the public schema.

```sh
curl -fsS --compressed https://api.zotero.org/schema | node scripts/schema.mjs
git diff -- src/bibliography/types.generated.ts
npm run check
```

Review new types and fields against the corresponding
[creation templates](https://www.zotero.org/support/dev/web_api/v3/write_requests)
and the exclusions in [ADR 0008](docs/adr/0008-explicit-records.md). Check for
new control fields or child types before accepting a snapshot. Update the
type-count test only after review. Builds and tests do not fetch this schema.
