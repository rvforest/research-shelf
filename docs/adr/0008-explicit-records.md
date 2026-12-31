# 0008. Accept explicit bibliographic records in add

## Status

Proposed

## Context

Some useful references, including technical blog posts, have stable URLs but
no DOI or arXiv ID. The assistant may already have enough bibliographic
metadata to save them. Fetching arbitrary pages would expand the trust
boundary. A separate tool for each type would duplicate import policy.

## Decision

Extend `add` with two mutually exclusive sources. An identifier uses the
[trusted resolvers](0006-metadata-providers.md). A record supplies Zotero
fields directly. It requires a title and an identity and bypasses resolvers.
Both paths share collection placement, tags, the versioned scan and one
conditional create. [Preservation of existing records](0005-preserve-existing-records.md)
applies to both.

Generate an offline list of bibliographic fields, title aliases and creator
roles from [Zotero's schema](https://api.zotero.org/schema). Validate with the
existing Zod dependency. Copy only fields for the selected type and separately
validated creators. This avoids a request for a template or a schema on every
call. Exclude annotations, attachments, notes and API control properties.

Use the existing DOI and arXiv comparisons. For explicit records, also compare
HTTP(S) URLs using the Web URL parser and [RFC 3986 normalization](https://www.rfc-editor.org/rfc/rfc3986#section-6).
Normalize scheme, host, default ports, dot segments, escape case and unreserved
escapes. Keep path case, reserved escapes, query order and fragments. Never
fetch the submitted URL. Write the supplied spelling, not the comparison key.

Check all pages for explicit records. Stop without writing if strong identifiers
disagree on a match, a journal article would match a preprint, multiple items
match, or the scan cannot finish. ISBN is a bibliographic field. An edition
can contain several chapters, so ISBN alone cannot identify an item.

## Consequences

No new runtime dependency or remote schema service is needed. Schema updates
require a reviewed regeneration. Validation covers the selected type, field
names, text shape, creator forms and supported identities. Zotero remains the
authority for field-specific constraints. Distinct URLs can describe the same
work. The server makes no fuzzy matches or guesses. The bounded scan can
block explicit imports in libraries larger than 2,000 top-level items.

[All architecture decisions](README.md)
