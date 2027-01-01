# 0009. Browse collections and tags through Zotero

## Status

Proposed

## Context

A caller may know where a reference was filed or how it was tagged without
knowing its title. Collection names can repeat, and a tag fragment can match
several names. Callers need a way to discover the key and exact names first.

## Decision

Expose flat, paginated `list_collections` and `list_tags` reads. Use Zotero's
`contains` mode for tag discovery. Keep one `search` operation for item summaries
and make text optional. Restrict a collection search to its direct top-level
items. Send each exact tag as a separate parameter so Zotero combines them
with AND alongside any text filter.

Follow [Zotero's search syntax](https://www.zotero.org/support/dev/web_api/v3/basics#searching)
to escape a leading hyphen. Reject ambiguous literals such as `||` and an
initial `\-` because the API documents no reliable literal encoding for them.

## Consequences

Each call reads one result page. Filtering a page locally would give misleading
totals, while building a complete tree or index would require extra requests
or stored state. Clients may need more pages to find a parent or narrow a tag
choice. Results can shift between calls as the library changes. Discovery
does not grant any collection or tag administration capability.

[All architecture decisions](README.md)
