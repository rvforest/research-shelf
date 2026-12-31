# 0004. Delegate inbound authentication to the host

## Status

Accepted

## Context

One deployment holds one personal library key. Any caller who reaches the
tools could act with that key's permissions. A second authentication flow
would introduce another set of credentials and access rules.

## Decision

Keep the ChatGPT Site owner-only and expose tools through its authenticated
`POST /mcp` route. Sites controls caller access. The Worker uses the managed
Zotero secret only for outbound Zotero requests and checks write scope
before creation.

## Consequences

The Worker cannot authenticate callers on its own. A different host must
enforce owner access before forwarding requests. Sharing a deployment would
give multiple callers access to one library. Multi-user support would require
a separate authorization and credential-isolation design.

[All architecture decisions](README.md)
