# 0003. Use the official MCP TypeScript SDK

## Status

Accepted

## Context

The public interface includes discovery, tool schemas, calls and structured
errors. A custom JSON-RPC dispatcher would make the project responsible for
protocol negotiation and transport compatibility.

## Decision

Use the official MCP TypeScript SDK in
[`src/mcp/server.ts`](../../src/mcp/server.ts). Register tools with Zod input
schemas and keep the operations callable independently of MCP.

## Consequences

The SDK handles protocol details. Its bundle size and runtime requirements
affect Worker compatibility. Check upgrades against the built ES module with
[`scripts/check.mjs`](../../scripts/check.mjs), since unit tests of the
operations alone cannot catch changes to discovery or transport behavior.

[All architecture decisions](README.md)
