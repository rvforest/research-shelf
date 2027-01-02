# Research Shelf

Research Shelf connects an AI assistant to a Zotero library through the Model Context Protocol (MCP). Search your references, look up a paper’s abstract and tags, or save a reference by DOI, arXiv ID or supplied bibliographic metadata.

It is designed for one user and one Zotero library. Imports stop safely when the duplicate check cannot establish that an item is absent, including when the library has more than 2,000 top-level records to scan.

## Motivation

Research Shelf started with a simple goal. When an AI assistant recommends a paper, you should be able to save it on the spot and find it in Zotero the next time you open your library, even if your computer was offline when you asked.

That workflow shaped the design for a private, single-user deployment.

- **Cloud-to-cloud.** Research Shelf talks directly to Zotero’s Web API.
- **Serverless.** A Cloudflare Worker runs on demand, so there’s no dedicated server to maintain.
- **Stateless.** Zotero handles storage and synchronization. Research Shelf needs no database of its own.
- **Non-destructive.** Saving an item with the same identifier again leaves the existing record, tags and collections intact.
- **Portable.** The core library operations are separate from the Worker that handles MCP requests.

## Tools

| Tool | Arguments | Result |
| --- | --- | --- |
| `list_collections` | Optional `limit`, `offset` | Flat `collections` array with `collection_key`, `name` and `parent_key` (null for roots) |
| `list_tags` | Optional `query`, `limit`, `offset` | `tags` array of names, optionally filtered by substring |
| `search` | Optional `query`, `mode`, `collection`, `tags`, `limit`, `offset` | `items` array of top-level bibliographic summaries |
| `get` | `item_key` from a search result | Bibliographic metadata including abstract, identifiers and tags when available |
| `add` | Exactly one of `identifier` or `record`, optional `collection` and `tags` | Creation or duplicate status, item key, title, Zotero link and metadata warnings |
| `organize` | `item_key`, optional `add_collections`, `remove_collections`, `add_tags` and `remove_tags` | `updated` or `unchanged`, item key, collection keys and tag names |

### Browsing the library

Each list or search call reads one page. Choose a `limit` of 1–50 (default 10)
and an `offset` of 0–1,000,000 (default 0). Each result includes `total` and
`next_offset`. Pass the latter back as `offset` with the same filters until it
is null. A parent collection can appear on a different page.

Zotero can undercount matching tags. A full tag page that reaches or exceeds
the reported count returns `total: null` and a next offset. Follow that offset
even if the next page is empty. A short nonempty page that exceeds the count
establishes the actual total. An empty page beyond the reported count ends
pagination with `total: null`.

Call `search` with `{}` to browse, or with `{"tags":["to-read"]}` to find items
by tag alone. For a more specific search, use a key from `list_collections`
and names from `list_tags`. For example, these arguments select items filed
directly in the given collection that match “telescope” and carry both tags.

```json
{
  "query": "telescope",
  "collection": "COLL2345",
  "tags": ["example", "-review"]
}
```

Subcollections are excluded. Text search defaults to `titleCreatorYear`.
Use `everything` to include indexed full text. Omit `query` when browsing
without text. Supplied queries must be nonblank and at most 250 characters.

`list_tags` searches for a literal substring. For example, `{"query":"100%"}`
requires the percent sign. Underscores and backslashes are literal too.

For `search`, pass 1–30 whole tag names of up to 100 characters each.
Zotero ignores case and accents when comparing names, so `résumé` can
match `resume` but a fragment like `rés` cannot match `résumé`.

Enter a leading
hyphen literally. Research Shelf escapes it for [Zotero’s search syntax](https://www.zotero.org/support/dev/web_api/v3/basics#searching).
Names containing `||`, beginning with `\-`, or containing control characters
or surrounding whitespace are rejected to avoid changing filter meaning.
These limits apply to search filters. Listing tags can still return those names.

### Organizing an item

Use `organize` to add or remove collection memberships or tags on one
existing top-level bibliographic item. Use keys from `list_collections` and
whole tag names of up to 255 characters. Matching is case-sensitive. Supply
at least one change, and put each name or key on only one side of the request.
Omitted memberships and bibliographic fields stay as they are.

```json
{
  "item_key": "TEST2345",
  "add_collections": ["COLL2345"],
  "add_tags": ["reviewed"],
  "remove_tags": ["to-read"]
}
```

If the item already has the requested memberships, the tool returns
`unchanged` without a write. A successful update returns the collections
and tags read back from Zotero. A conflict (`library_changed`) or an
uncertain write (`write_unknown_recheck`) requires checking the current
item before trying again. With `organization_readback_failed`, Zotero
confirmed the write and the post-write read failed. Read again to check
membership.

### Saving papers

For example, ask your assistant to “Save arXiv:1706.03762 with the tag transformers.” The equivalent `add` arguments are

```json
{
  "identifier": "arXiv:1706.03762",
  "tags": ["transformers"]
}
```

Research Shelf resolves supported journal articles, conference papers and preprints through Crossref, and arXiv submissions through the arXiv API. You can also use HTTPS DOI and arXiv links. Only metadata is imported. The server does not retrieve PDFs or scrape web pages.

### Saving supplied metadata

To save a blog post, pass a Zotero `record` to the same `add` tool. Supply
`tags` and an existing `collection` key outside the record for either input form.

```json
{
  "record": {
    "itemType": "blogPost",
    "title": "A field guide to example data",
    "blogTitle": "Example Lab",
    "url": "https://example.org/posts/field-guide",
    "creators": [{ "creatorType": "author", "name": "Example Lab" }]
  },
  "tags": ["reading"]
}
```

Research Shelf sends only supplied bibliographic metadata and placement to
Zotero. It never visits the URL or contacts metadata providers for a record.
Omit unavailable fields. Use [Zotero field names and creator roles](https://www.zotero.org/support/dev/web_api/v3/types_and_fields)
for the selected type. Each creator needs a role and either a single
`name` or a `lastName` with optional `firstName`.

- Use a top-level bibliographic type such as `webpage`, `report`, `book` or
  `blogPost`. Supply a nonempty `title` (`caseName` for cases, `subject` for
  email, `nameOfAct` for statutes).
- Include a DOI, arXiv identifier (for example, a preprint's `archiveID`),
  or absolute HTTP(S) URL. ISBN is accepted where applicable but cannot
  identify a record on its own.
- Omit keys, versions, state, relations and child items. Unknown fields and
  inappropriate creator roles cause validation errors.

### Import results

- `created` means Zotero confirmed the new item. Supply an existing collection key to file it on creation.
- `already_exists` returns the matching item without changing its tags or collections.
- `revision_mismatch` means the requested arXiv revision differs from the saved revision or the saved revision could not be verified.

Explicit records also match by normalized web address. Host case and default
ports are normalized. Path case, query parameters and fragments matter.
Conflicting identities (`identifier_conflict`) and multiple matching records
(`ambiguous_identity`) stop the import without a write. Titles alone never match.
Explicit records require a complete scan to establish a unique match.

A journal DOI and an arXiv manuscript can coexist. The duplicate check reads up to 2,000 top-level records. If it reaches the limit without establishing absence, the import stops. Writes use a library version check. After a conflict or uncertain write result, check the library before retrying.

### Results and errors

Search summaries use the title for each record type, including a case’s
`caseName`. The `get` tool returns the bibliographic fields listed for the
item type, creators and tags. It omits server state such as versions and
relations. New fields require a schema refresh.

Version 0.3 replaces status-based errors such as `zotero_404` and
`metadata_429` with named errors. A missing library resource returns
`not_found` and missing provider metadata returns `metadata_not_found`.
For `rate_limited`, wait for `retry_after_seconds` when supplied.
Check permissions for `permission_denied` or `write_scope_required`.
Other HTTP failures can return `library_failure` or `metadata_failure`.
After `library_changed` (formerly `conflict`) or `write_unknown_recheck`,
check the library before attempting another import.

## Build and test

Use Node.js 24, npm and Bash. From the repository root, run

```sh
npm ci
npm run check
```

The checks verify formatting, run unit tests, type-check the Worker and tests, build and validate the ES module, then exercise MCP discovery and tool calls against fixtures and mocked APIs. No credentials are required. The entry point is `dist/server/index.js`.

## Deployment

The host must authenticate every request to the MCP endpoint before it reaches the server. Keep the deployment accessible only to its owner: anyone granted tool access could use the same Zotero key. The Worker has no separate login or per-user library isolation. In the included Worker, the endpoint is `POST /mcp`; another host may choose a different route.

Store `ZOTERO_API_KEY` in managed secrets, never in source or deployment manifests. Use a dedicated key with personal library read access; grant write access if you need imports or organization. A write-enabled key has broader permissions than the tools expose. Revoke the key if compromised.

### Targeting a group library

Leave `ZOTERO_GROUP_ID` unset for the key owner's personal library. To target
one group, set it to the numeric group ID in the deployment environment.
Use a dedicated `ZOTERO_API_KEY` with a grant for that specific group. Personal
library access is optional. Grant write access only if the deployment needs
imports. A missing group grant fails closed, even if the key grants personal
access or access to all groups. Each deployment targets one fixed library.

### Tested deployment: ChatGPT Sites

ChatGPT Sites provides authentication for the included Worker's `POST /mcp` route. Keep the Site owner-only.

1. Create a private Worker Site. In the deployment checkout, set the Site’s assigned project ID in `.openai/hosting.json` and include `mcp` in its capabilities. A minimal example appears below. The manifest is ignored by Git.
2. Run `npm run check` and deploy the contents of `dist/` through Sites. Without a key, search for `telescope` and retrieve `TEST2345`. Responses identify the synthetic fixture. Writes are disabled.
3. Create a dedicated [Zotero API key](https://www.zotero.org/settings/keys) with personal library read access. Save it as the Site secret `ZOTERO_API_KEY` and redeploy. The server discovers the library ID from the key.
4. Search for a known item and verify that the response source is `zotero`. If you want to save papers, replace the secret with a dedicated key that also grants personal library write access and redeploy. Check that `can_add` is true.

```json
{
  "project_id": "YOUR_SITE_PROJECT_ID",
  "capabilities": ["mcp"]
}
```

## Implementation

The [Worker entry point](src/worker/index.ts) connects the [MCP server](src/mcp/server.ts) to ChatGPT Sites. The server uses the [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) to expose [library operations](src/operations/). Operations use [typed library and resolver interfaces](src/operations/library.ts). The [Zotero client](src/zotero/client.ts) and [metadata providers](src/metadata/) handle external requests. [Bibliography](src/bibliography/) owns record validation, titles and identity comparisons.

Research Shelf implements its own Zotero client. The [architecture decision records](docs/adr/README.md) explain the design and its trade-offs.

See the [contributor guide](CONTRIBUTING.md) for development and testing. Research Shelf is licensed under [MIT](LICENSE); dependency licenses are listed in the [third-party notices](THIRD_PARTY.md).

## Related projects

[Zotero MCP](https://github.com/54yyyu/zotero-mcp) and [Cloudflare Zotero MCP](https://github.com/yousiki/cloudflare-zotero-mcp) are two other open-source projects that connect AI assistants to Zotero through MCP.
