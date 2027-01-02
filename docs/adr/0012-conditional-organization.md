# 0012. Apply item membership changes as one conditional update

## Status

Accepted

## Context

Callers need to move an item between collections and change its labels.
Zotero represents each field as an array. Sending a caller's partial list
as a replacement could discard memberships, and a read followed by an
unconditional write could overwrite a concurrent edit.

## Decision

Accept additions and removals for one item in the configured library.
Read its current version and memberships, validate new collection targets,
and merge the changes while preserving untouched tag objects. Send one
[conditional item update](https://www.zotero.org/support/dev/web_api/v3/write_requests#partial-item_updating_patch)
with only the changed fields. Skip the write if membership is already as
requested. Read the confirmed update back to report the resulting
memberships.

## Consequences

One call changes the item's organization without editing bibliographic
fields. A conflict or uncertain response ends the call without retrying
the write. A caller can check current state before making a new request.
A failed readback after a confirmed update is reported separately.

[All architecture decisions](README.md)
