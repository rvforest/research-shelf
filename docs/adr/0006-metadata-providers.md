# 0006. Resolve identifiers through trusted metadata providers

## Status

Accepted

## Context

A DOI or arXiv link identifies a work, but following arbitrary links would
let callers choose network destinations. A publisher page can also be
ambiguous about which work or revision it describes.

## Decision

Parse supported identifiers and HTTPS links locally. Build requests to
fixed Crossref or arXiv API endpoints, disable redirects and set timeouts.
Keep Zotero credentials out of provider calls. Check the returned identifier
and require a usable title. Report missing optional metadata as warnings.

## Consequences

Providers receive the identifier being resolved. Coverage depends on their
records and the supported Zotero type mappings. Unsupported DOIs and general
web pages can fail to import. A new provider needs an explicit endpoint,
identity checks, field mapping and synthetic failure cases.

[All architecture decisions](README.md)
