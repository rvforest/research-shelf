# 0007. Separate hosting, MCP and library operations

## Status

Superseded by [0011](0011-typed-library.md)

## Context

The Worker serves HTTP requests, while the work of looking up a paper,
checking for duplicates and creating an item uses standard Web APIs. Keeping
all of that code under one hosting directory made it hard to tell which
parts could run independently. Splitting the project into packages would
introduce separate builds and dependency management without a second consumer.

## Decision

Keep one TypeScript package under `src/`. Dependencies flow from the host
through the MCP adapter to the operations and their data sources.

- [Worker](../../src/worker/index.ts) owns routing, environment bindings and
  the HTTP transport. It chooses the live client or the
  [synthetic library](../../src/fixtures/library.ts).
- [MCP server](../../src/mcp/server.ts) registers tools and formats results.
  It receives a function that opens the library on demand, so discovery
  requires no Zotero access.
- [Operations](../../src/operations/) implement search, retrieval and import
  policy. They accept an injected library client and use no MCP types.
- [Zotero](../../src/zotero/) owns authenticated requests and API schemas.
  [Metadata](../../src/metadata/) owns identifier parsing and provider
  lookups. Providers may use Zotero data types but receive no Zotero key.
- [Response handling](../../src/response.ts) shares JSON validation and
  error reporting across the clients.

## Consequences

A different host can reuse the server factory with its own transport and
authentication. Tests can exercise operations without starting a server.
New metadata providers need a mapping to Zotero fields and an explicit
selection in the import operation. Keep host-specific dependencies at the
entry point and verify the assembled Worker with the bundled MCP checks.

[All architecture decisions](README.md)
