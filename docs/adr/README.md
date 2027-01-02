# Architecture decision records

These records explain the choices behind Research Shelf. See the
[contributor guide](../../CONTRIBUTING.md) for how to propose or replace a decision.

| ADR | Decision | Status |
| --- | --- | --- |
| 0001 | [Run as a stateless, serverless Worker](0001-stateless-worker.md) | Accepted |
| 0002 | [Use the Zotero Web API directly](0002-zotero-web-api.md) | Accepted |
| 0003 | [Use the official MCP TypeScript SDK](0003-mcp-sdk.md) | Accepted |
| 0004 | [Delegate inbound authentication to the host](0004-host-authentication.md) | Accepted |
| 0005 | [Preserve existing records on import](0005-preserve-existing-records.md) | Accepted |
| 0006 | [Resolve identifiers through trusted metadata providers](0006-metadata-providers.md) | Accepted |
| 0007 | [Separate hosting, MCP and library operations](0007-source-boundaries.md) | Superseded by [0011](0011-typed-library.md) |
| 0008 | [Accept explicit bibliographic records in add](0008-explicit-records.md) | Accepted |
| 0009 | [Browse collections and tags through Zotero](0009-library-browsing.md) | Proposed |
| 0010 | [Target one Zotero library per deployment](0010-one-library-per-deployment.md) | Accepted |
| 0011 | [Use typed library and resolver interfaces](0011-typed-library.md) | Accepted |
| 0012 | [Apply item membership changes as one conditional update](0012-conditional-organization.md) | Accepted |
