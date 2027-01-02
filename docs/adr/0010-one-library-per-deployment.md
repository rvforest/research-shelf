# 0010. Target one Zotero library per deployment

## Status

Accepted

## Context

A deployment may serve a personal library or a dedicated group library, such
as a group used to test imports before a production release. Allowing a caller
to choose a library on each request would support cross-library workflows,
but it would also make callers responsible for selecting the right write
destination and tracking which library each item key belongs to.

## Decision

Configure one library per deployment. Leave `ZOTERO_GROUP_ID` unset to use
the key owner's personal library. Set it to target a specific group. The key
must report an explicit grant for that group. If the ID is invalid or the
grant is missing, the server fails closed. Write access comes from the grant
for the configured library.

All library operations, including duplicate checks, write version checks
and item links, use the configured target. Tool arguments do not select a
library. This extends the target resolution described in
[ADR 0002](0002-zotero-web-api.md).

## Consequences

Callers select a library by choosing its deployment. This gives each MCP
connection one predictable write destination and lets a staging deployment
use a key scoped to its test group. Using another library requires another
deployment and its own key configuration.

Revisit the decision if callers regularly need to search across libraries
or move references between them. Those workflows would require results to
identify their source library and writes to specify an explicit destination.

[All architecture decisions](README.md)
