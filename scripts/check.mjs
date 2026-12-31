import worker from "../dist/server/index.js";
import assert from "node:assert/strict";
let posts = 0;
const rows = [];
globalThis.fetch = async (url, init) => {
  if (url === "https://api.zotero.org/keys/current")
    return Response.json({
      userID: 7,
      access: { user: { library: true, write: true } },
    });
  if (url.startsWith("https://api.crossref.org/works/")) {
    assert.equal(init.headers, undefined);
    return Response.json({
      message: {
        DOI: "10.1234/example",
        type: "journal-article",
        title: ["Sample"],
      },
    });
  }
  if (url.startsWith("https://api.zotero.org/users/7/items/top?"))
    return Response.json(rows, {
      headers: {
        "Last-Modified-Version": "8",
        "Total-Results": String(rows.length),
      },
    });
  assert.equal(url, "https://api.zotero.org/users/7/items");
  assert.equal(init.method, "POST");
  posts++;
  rows.push({ key: "TEST2345", data: JSON.parse(init.body)[0] });
  return Response.json({ successful: { 0: { key: "TEST2345" } } });
};
let calls = 0;
for (const [method, params] of [
  ["server/discover", {}],
  ["tools/list", {}],
  ["tools/call", { name: "search", arguments: { query: "telescope" } }],
  ["tools/call", { name: "get", arguments: { item_key: "TEST2345" } }],
  ...Array(2).fill([
    "tools/call",
    { name: "add", arguments: { identifier: "10.1234/example" } },
  ]),
]) {
  const response = await worker.fetch(
    new Request("https://example.org/mcp", {
      method: "POST",
      headers: {
        "MCP-Protocol-Version": "2026-07-28",
        "MCP-Method": method,
        ...(params.name ? { "MCP-Name": params.name } : {}),
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method,
        params: {
          ...params,
          _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientInfo": {
              name: "test",
              version: "1",
            },
            "io.modelcontextprotocol/clientCapabilities": {},
          },
        },
      }),
    }),
    params.name === "add" ? { ZOTERO_API_KEY: "mock" } : {},
  );
  const { result } = await response.json();
  assert.equal(response.status, 200);
  if (method === "server/discover")
    assert.ok(result.supportedVersions.includes("2026-07-28"));
  else if (method === "tools/list")
    assert.deepEqual(
      result.tools.map((t) => t.name),
      ["search", "get", "add"],
    );
  else if (params.name === "add")
    assert.equal(
      result.structuredContent.status,
      calls++ === 0 ? "created" : "already_exists",
    );
  else assert.equal(result.structuredContent.source, "synthetic_fixture");
}
assert.equal(
  (
    await worker.fetch(
      new Request("https://example.org/external-mcp", { method: "POST" }),
      {},
    )
  ).status,
  404,
);
assert.equal(posts, 1);
