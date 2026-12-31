# 0005. Preserve existing records on import

## Status

Accepted

## Context

A saved item can contain corrections, tags and collection assignments.
Repeating an import after an interrupted request must preserve that
work. Title similarity alone cannot establish that two records are the same.

## Decision

Match normalized DOI or base arXiv ID. Return the existing key without
changing the item. Report an explicit revision mismatch when the requested
arXiv version differs or cannot be verified. Keep a preprint and a later
journal article distinct unless they share the identifier being imported.

Apply optional tags and collection placement only at creation. Check the
library version across pages, condition the write on that version and
inspect the per-item outcome. Stop if the scan cannot establish absence.

## Consequences

Repeated imports cannot retag or refresh an item. Missing identifiers can
prevent detection. The current scan stops at 2,000 top-level records, so
larger libraries can block new imports. Concurrent edits can cause conflicts.
After an uncertain write, check the library before retrying. There is no
exactly-once guarantee.

[All architecture decisions](README.md)
