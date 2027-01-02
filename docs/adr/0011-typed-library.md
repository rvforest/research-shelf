# 0011. Use typed library and resolver interfaces

## Status

Accepted

## Context

[ADR 0007](0007-source-boundaries.md) isolated the Worker and MCP server.
Operations still built Zotero paths and decoded responses. The synthetic
library had to parse the same paths. Direct imports could contact a provider
before discovering that writes were disabled.

## Decision

Keep one package. The Worker assembles the library and resolver. MCP registers
tools, opens the library lazily and serializes typed errors and results.
[Operations](../../src/operations/library.ts) define the capabilities they
consume and own pagination, write authorization, scan completeness and
uniqueness. Search can filter items. A duplicate scan requires an unfiltered
page and a library version. Creation takes that version and returns one key.

The Zotero adapter handles API syntax, validation, permission enforcement,
conditional writes and uncertain outcomes. Metadata selects trusted providers
and validates responses without Zotero credentials. Bibliography owns the
generated field lists, title aliases, identity comparisons and record rules.

Return only type-specific bibliographic fields, creators and tags from get.
Expose actionable failure codes and retry delays through MCP. Keep arbitrary
upstream payloads and exception messages private.

## Consequences

A generic request helper would require less interface code, but every
consumer would need to understand Zotero response conventions. The typed
interface lets operation tests use plain records. Adapter tests still need
to exercise real encodings with mock network calls. New library capabilities
require updating the interface, adapter and fixture. New bibliographic fields
need a reviewed schema refresh before get exposes them.
