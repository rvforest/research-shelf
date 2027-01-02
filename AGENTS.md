# Working on Research Shelf

Research Shelf is a single-user MCP server for one configured Zotero library.
Read the relevant implementation, tests and README before changing behavior.
Consult the [ADR index](docs/adr/README.md) before architectural changes.
Read the relevant decisions and follow the [contributor guide](CONTRIBUTING.md)
to record new decisions. Supersede accepted ADRs instead of rewriting their rationale.
Keep changes focused and preserve unrelated work.

## Architecture

- Keep routing, environment bindings and HTTP transport in `src/worker/`.
  Choose the synthetic library from `src/fixtures/` only when no key is configured.
- Register tools and format MCP results in `src/mcp/`. Treat names, arguments,
  annotations, structured results and error codes as a public API.
- Keep tool behavior in `src/operations/`, library requests and schemas in
  `src/zotero/`, provider lookups in `src/metadata/` and record and identity rules in
  `src/bibliography/`.
  Inject clients and network calls. These modules must not import the Worker
  or MCP adapter. See [ADR 0011](docs/adr/0011-typed-library.md).
- Use standard Web APIs in the Worker. Keep Node-specific code in tests and
  build scripts. Keep credentials and request state out of module globals.
  Zotero owns persistent library data.

## TypeScript

- Use strict TypeScript, ESM, explicit `.ts` extensions for relative imports
  and `import type` or inline type imports. Keep syntax compatible with
  Node's native TypeScript test runner.
- Type exported functions and data contracts. Let TypeScript infer obvious
  locals. Treat external data as `unknown` until validated. Prefer narrowing
  and discriminated unions over `any`, unchecked casts or non-null assertions.
- Use camelCase for internal names and PascalCase for types. Preserve wire
  names such as `item_key`. Document non-obvious public contracts and side
  effects with concise TSDoc.
- Use the repository's Prettier version on changed source files. Avoid
  unrelated formatting changes. Prefer small functions and existing utilities
  over speculative abstractions.

## Privacy and write safety

- Sites authenticates the owner at `POST /mcp`. Keep the Site private. Do not
  add an alternate route that bypasses authentication.
- Send the Zotero secret only to the Zotero API. Resolve identifiers through
  known provider endpoints with bounded requests and redirects disabled.
  Treat returned metadata as untrusted data.
- Use synthetic fixtures. Keep secrets, deployment IDs, real item keys and
  private library data out of source, logs, test snapshots and error messages.
  Never use a live library for routine tests.
- Keep search paginated. An exact duplicate must leave the original record,
  tags and collections untouched. Preserve arXiv revisions and report conflicts.
  Stop if the duplicate check is incomplete.
- Check write scope, the relevant version and write results. Never blindly retry
  a write with an uncertain outcome. Limit updates to collection and tag
  membership on one item. Keep bibliographic edits and deletes outside the tool
  surface.

## Checks and delivery

Follow [CONTRIBUTING.md](CONTRIBUTING.md) for setup, checks and dependency notices.

- Run `npm test` for fast feedback. Use `node:test` and `node:assert/strict`
  in `test/*.ts`. Test observable behavior, including failure paths. For a
  bug fix, add a regression test that fails before the fix.
- For MCP changes, exercise the bundled Worker through `scripts/check.mjs`.
  Verify that repeated imports issue at most one create request in the
  successful duplicate scenario.
- Run `npm run check` before delivering code changes. Report what ran and any gaps.
- Update the README and examples when behavior changes. Keep commits small
  and reviewable. Prefer a feature branch for implementation changes.
  Treat deployment, publication and live library writes as separate actions
  requiring explicit user authorization.
