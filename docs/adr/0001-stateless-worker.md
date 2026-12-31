# 0001. Run as a stateless, serverless Worker

## Status

Accepted

## Context

An assistant should be able to save a paper while the user's desktop is
offline. A desktop process would depend on that machine's availability.
An always-running service or a synchronized local index would add operational
work for a single library.

## Decision

Run each MCP request on demand in a Cloudflare Worker. Keep request state
local to the invocation. Use Zotero as the system of record and let it handle
synchronization. Pass pagination offsets back to the caller.

## Consequences

There is no application database to provision or reconcile. Each operation
depends on upstream availability and must fit within one invocation. Backoff
state is local to the current client. A future background sync or persistent
index would need its own consistency and recovery design.

[All architecture decisions](README.md)
