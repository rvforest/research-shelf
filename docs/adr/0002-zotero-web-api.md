# 0002. Use the Zotero Web API directly

## Status

Accepted

## Context

The server needs a small set of personal library operations. A full Zotero
MCP service would also bring its own deployment model. A general API client
would simplify request construction but still leave import policy and
conflict handling to the application.

## Decision

Implement the required Zotero Web API v3 calls in
[`src/zotero/client.ts`](../../src/zotero/client.ts). Resolve the personal library from
the configured key and inject the client into operations. Keep metadata
provider requests separate from authenticated Zotero requests.

## Consequences

The Worker controls which requests carry the key and which writes can be
issued. The project owns pagination, rate-limit handling, version headers
and per-item response checks. Revisit the client choice if the API surface
expands substantially.

[All architecture decisions](README.md)
