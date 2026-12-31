# Research Shelf

Research Shelf connects an AI assistant to a personal Zotero library through the Model Context Protocol (MCP). Search your references, look up a paper’s abstract and tags, or save a paper by DOI or arXiv ID.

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
| `search` | `query`, optional `limit` (1–50, default 10), `offset` (default 0), `mode` | One page of summaries, the total count and the next offset |
| `get` | `item_key` from a search result | Bibliographic metadata including abstract, identifiers and tags when available |
| `add` | `identifier`, optional `collection` and `tags` | Creation or duplicate status, item key, title, Zotero link and metadata warnings |

Search defaults to `titleCreatorYear`. Use `everything` for Zotero’s broader search, including indexed full text. Pass `next_offset` back as `offset` to read another page. A null offset marks the end.

### Saving papers

For example, ask your assistant to “Save arXiv:1706.03762 with the tag transformers.” The equivalent `add` arguments are

```json
{
  "identifier": "arXiv:1706.03762",
  "tags": ["transformers"]
}
```

Research Shelf resolves supported journal articles, conference papers and preprints through Crossref, and arXiv submissions through the arXiv API. You can also use HTTPS DOI and arXiv links. Only metadata is imported. The server does not retrieve PDFs or scrape web pages.

- `created` means Zotero confirmed the new item. Supply an existing collection key to file it on creation.
- `already_exists` returns the matching item without changing its tags or collections.
- `revision_mismatch` means the requested arXiv revision differs from the saved revision or the saved revision could not be verified.

Matching uses normalized identifiers, not title similarity. A journal DOI and an arXiv manuscript can coexist. The duplicate check reads up to 2,000 top-level records. If it reaches the limit without establishing absence, the import stops. Writes use a library version check. After a conflict or uncertain write result, check the library before retrying.

## Build and test

Use Node.js 24, npm and Bash. From the repository root, run

```sh
npm ci
npm run check
```

The checks run unit tests, type-check the Worker, build and validate the ES module, then exercise MCP discovery and tool calls against fixtures and mocked APIs. No credentials are required. The entry point is `dist/server/index.js`.

## Private deployment on ChatGPT Sites

**Keep the Site owner-only.** Sites authenticates requests to `POST /mcp`. Anyone granted access to the tools could use the same Zotero key. The Worker has no separate login or per-user library isolation. Other hosts must supply their own authentication and access controls before exposing the endpoint.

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

The tool surface excludes updates and deletes. A write-enabled key has broader permissions than the tools expose. Keep it in managed secrets and revoke it if compromised.

## Dependency notices

After changing dependencies, run `npm ci` and `npm run licenses`. Review and commit the updated [notices](THIRD_PARTY.md). The build checks for drift and copies the notices into `dist/`. Run `npm run licenses:check` to check them separately.

The generator includes all locked runtime dependencies, even if bundling removes some code. It stops on unrecognized licenses or missing texts. The versioned exception in `scripts/licenses/` supplies the [upstream license](https://github.com/nodable/val-parsers/blob/main/LICENSE) missing from the `@nodable/entities` package.

## Implementation

[Zotero Web API v3](https://www.zotero.org/support/dev/web_api/v3/start) requests and read operations live in `worker/read.ts`. Identifier resolution and duplicate checks live in `worker/add.ts`. The Worker entry point registers tools with the [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk).

Research Shelf implements its own Zotero client. See [third-party notices](THIRD_PARTY.md) for dependency licenses.

## Related projects

[Zotero MCP](https://github.com/54yyyu/zotero-mcp) and [Cloudflare Zotero MCP](https://github.com/yousiki/cloudflare-zotero-mcp) are two other open-source projects that connect AI assistants to Zotero through MCP.
