import worker from "../dist/server/index.js";
import assert from "node:assert/strict";
// Give each scenario a separate library, request counts and failure mode.
function scenario({ timeout = false, initial = [] } = {}) {
  let posts = 0;
  let metadataCalls = 0;
  const unexpected = [];
  let libraryCalls = 0;
  const rows = [...initial];
  globalThis.fetch = async (url, init) => {
    if (url.includes("api.zotero.org/")) libraryCalls++;
    if (url === "https://api.zotero.org/keys/current")
      return Response.json({
        userID: 7,
        access: { user: { library: true, write: true } },
      });
    if (url.startsWith("https://api.crossref.org/works/")) {
      metadataCalls++;
      assert.equal(init.headers, undefined);
      return Response.json({
        message: {
          DOI: decodeURIComponent(
            url.slice("https://api.crossref.org/works/".length),
          ),
          type: "journal-article",
          title: ["Sample"],
        },
      });
    }
    if (url.startsWith("https://api.zotero.org/users/7/tags?")) {
      const params = new URL(url).searchParams;
      assert.equal(init.method, "GET");
      assert.equal(params.get("limit"), "5");
      return Response.json(
        [
          {
            tag: "sample-tag",
            links: {
              self: {
                href: "https://example.org/tags/sample-tag",
                type: "application/json",
              },
            },
            meta: { type: 0, numItems: 1 },
          },
        ],
        { headers: { "Total-Results": "0" } },
      );
    }
    if (url.startsWith("https://api.zotero.org/users/7/items/top?"))
      return Response.json(rows, {
        headers: {
          "Last-Modified-Version": "8",
          "Total-Results": String(rows.length),
        },
      });
    if (url !== "https://api.zotero.org/users/7/items") unexpected.push(url);
    assert.equal(url, "https://api.zotero.org/users/7/items");
    assert.equal(init.method, "POST");
    posts++;
    if (timeout) return new Response(null, { status: 504 });
    const key = "TEST234" + (5 + rows.length);
    rows.push({ key, data: JSON.parse(init.body)[0] });
    return Response.json({ successful: { 0: { key } } });
  };
  return {
    rows,
    get posts() {
      return posts;
    },
    get metadataCalls() {
      return metadataCalls;
    },
    get libraryCalls() {
      return libraryCalls;
    },
    unexpected,
  };
}
const paper = { name: "add", arguments: { identifier: "10.1234/example" } };
async function rpc(
  method,
  params,
  env = params.name === "add" ? { ZOTERO_API_KEY: "mock" } : {},
) {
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
    env,
  );
  const envelope = await response.json();
  assert.equal(response.status, 200);
  return envelope;
}
const discovery = scenario();
for (const [method, params] of [
  ["server/discover", {}],
  ["tools/list", {}],
  ["tools/call", { name: "search", arguments: { query: "telescope" } }],
  ["tools/call", { name: "get", arguments: { item_key: "TEST2345" } }],
]) {
  const { result } = await rpc(method, params);
  if (method === "server/discover")
    assert.ok(result.supportedVersions.includes("2026-07-28"));
  else if (method === "tools/list")
    assert.deepEqual(
      result.tools.map((t) => t.name),
      ["search", "list_collections", "list_tags", "get", "add", "organize"],
    );
  else {
    assert.equal(result.structuredContent.source, "synthetic_fixture");
    if (params.name === "search")
      assert.equal(result.structuredContent.items[0].item_key, "TEST2345");
    else
      assert.equal(
        result.structuredContent.metadata.title,
        "Synthetic telescope observations",
      );
  }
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
assert.equal(discovery.libraryCalls, 0);
assert.deepEqual(discovery.unexpected, []);
const imports = scenario();
for (const expected of ["created", "already_exists"]) {
  const { result } = await rpc("tools/call", paper);
  assert.equal(result.structuredContent.status, expected);
  assert.equal(result.structuredContent.item_key, "TEST2345");
  assert.equal(imports.posts, 1);
  assert.equal(imports.metadataCalls, 1);
}
assert.deepEqual(imports.unexpected, []);
const timeout = scenario({ timeout: true });
const failed = await rpc("tools/call", paper);
assert.equal(failed.result.isError, true);
assert.equal(failed.result.structuredContent.error, "write_unknown_recheck");
assert.equal(timeout.posts, 1);
assert.deepEqual(timeout.unexpected, []);

const browsing = scenario();
const {
  result: { tools },
} = await rpc("tools/list", {});
for (const name of ["search", "list_collections", "list_tags"]) {
  const tool = tools.find((t) => t.name === name);
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.equal(tool.inputSchema.required?.length ?? 0, 0);
  const { result } = await rpc("tools/call", { name, arguments: {} });
  assert.equal(result.structuredContent.source, "synthetic_fixture");
  assert.equal(
    result.structuredContent.total,
    { search: 1, list_collections: 2, list_tags: 3 }[name],
  );
}
const browse = (name, args) => rpc("tools/call", { name, arguments: args });
const child = await browse("list_collections", { offset: 1 });
const collection = child.result.structuredContent.collections[0].collection_key;
const matches = await browse("list_tags", { query: "view" });
assert.deepEqual(matches.result.structuredContent.tags, ["-review"]);
for (const query of ["0", "%", "_"]) {
  const { result } = await browse("list_tags", { query });
  assert.deepEqual(result.structuredContent.tags, ["100%_ready"]);
  assert.equal(result.structuredContent.total, 1);
}
const filtered = await browse("search", {
  collection,
  tags: ["ÉXAMPLE", "-review"],
});
assert.equal(filtered.result.structuredContent.items[0].item_key, "TEST2345");
const invalid = await browse("search", { tags: ["one || two"] });
assert.ok(invalid.error?.code === -32602 || invalid.result?.isError);
assert.match(JSON.stringify(invalid), /Whole-name tag filters/);
const missing = await browse("search", { collection: "NONE2345" });
assert.equal(missing.result.isError, true);
assert.equal(missing.result.structuredContent.error, "not_found");

assert.equal(browsing.libraryCalls, 0);
assert.deepEqual(browsing.unexpected, []);
const { result: undercount } = await rpc(
  "tools/call",
  { name: "list_tags", arguments: { limit: 5 } },
  { ZOTERO_API_KEY: "mock" },
);
assert.deepEqual(undercount.structuredContent, {
  source: "zotero",
  can_add: true,
  tags: ["sample-tag"],
  total: 1,
  next_offset: null,
});

const records = scenario({
  initial: [
    {
      key: "TEST2345",
      data: {
        itemType: "journalArticle",
        title: "Sample",
        DOI: "10.1234/example",
      },
    },
  ],
});
const schema = tools.find((t) => t.name === "add").inputSchema;
assert.ok(schema.properties.record && schema.properties.identifier);
const record = {
  itemType: "blogPost",
  title: "Post",
  blogTitle: "Blog",
  url: "https://example.org/Entry",
};
const addRecord = (args) => rpc("tools/call", { name: "add", arguments: args });

for (const args of [
  {},
  { record, identifier: "10.1234/example" },
  { record: { ...record, key: "TEST2345" } },
  { record: { ...record, creators: [{ creatorType: "editor", name: "A" }] } },
  { record: { ...record, url: undefined } },
]) {
  const res = await addRecord(args);
  assert.ok(
    res.error?.code === -32602 || res.result?.isError,
    JSON.stringify(res),
  );
  assert.match(JSON.stringify(res), /record|identifier|creatorType/);
}
assert.equal(records.libraryCalls, 0);
const placement = { tags: ["sample"], collection: "COLL2345" };
const created = await addRecord({ record, ...placement });
assert.equal(created.result.structuredContent.status, "created");
assert.deepEqual(records.rows[1].data, {
  ...record,
  tags: [{ tag: "sample" }],
  collections: ["COLL2345"],
});
const duplicate = await addRecord({
  record: { ...record, url: "https://EXAMPLE.ORG:443/Entry" },
  tags: ["other"],
});
assert.equal(duplicate.result.structuredContent.status, "already_exists");
assert.equal(
  duplicate.result.structuredContent.item_key,
  created.result.structuredContent.item_key,
);
assert.equal(records.posts, 1);
assert.equal(records.metadataCalls, 0);

const explicitPaper = await addRecord({
  record: {
    itemType: "journalArticle",
    title: "Article",
    DOI: "10.1234/EXAMPLE",
  },
});
assert.equal(explicitPaper.result.structuredContent.status, "already_exists");
assert.equal(explicitPaper.result.structuredContent.item_key, "TEST2345");
const conflict = await addRecord({
  record: { ...record, DOI: "10.1234/example" },
});
assert.equal(conflict.result.structuredContent.error, "ambiguous_identity");
assert.equal(records.posts, 1);
assert.equal(records.metadataCalls, 0);
assert.deepEqual(records.unexpected, []);
const groupRequests = [];
globalThis.fetch = async (url, init) => {
  const { pathname } = new URL(url);
  groupRequests.push(pathname);
  assert.equal(init.method, "GET");
  if (pathname === "/keys/current")
    return Response.json({
      userID: 7,
      access: { user: [], groups: { 19: { library: true, write: false } } },
    });
  assert.equal(pathname, "/groups/19/tags");
  return Response.json([{ tag: "group-fixture" }], {
    headers: { "Total-Results": "1" },
  });
};
const tagCall = { name: "list_tags", arguments: {} };
const group = await rpc("tools/call", tagCall, {
  ZOTERO_API_KEY: "mock",
  ZOTERO_GROUP_ID: "19",
});
assert.deepEqual(group.result.structuredContent, {
  source: "zotero",
  can_add: false,
  tags: ["group-fixture"],
  total: 1,
  next_offset: null,
});
const deniedGroup = await rpc("tools/call", tagCall, {
  ZOTERO_API_KEY: "mock",
  ZOTERO_GROUP_ID: "20",
});
assert.equal(
  deniedGroup.result.structuredContent.error,
  "group_library_required",
);
assert.deepEqual(groupRequests, [
  "/keys/current",
  "/groups/19/tags",
  "/keys/current",
]);

const organizeCalls = [];
let organization = {
  itemType: "book",
  title: "Example",
  tags: [{ tag: "Imported", type: 1 }],
  collections: [],
};
globalThis.fetch = async (url, init) => {
  const path = new URL(url).pathname;
  organizeCalls.push(init.method + " " + path);
  if (path === "/keys/current")
    return Response.json({
      userID: 7,
      access: { user: [], groups: { 19: { library: true, write: true } } },
    });
  if (path === "/groups/19/collections/COLL2345")
    return Response.json({
      key: "COLL2345",
      data: { name: "Sample", parentCollection: false },
    });
  assert.equal(path, "/groups/19/items/TEST2345");
  if (init.method === "PATCH") {
    assert.equal(
      new Headers(init.headers).get("If-Unmodified-Since-Version"),
      "22",
    );
    const patch = JSON.parse(init.body);
    assert.deepEqual(patch, {
      collections: ["COLL2345"],
      tags: [{ tag: "Imported", type: 1 }, { tag: "reviewed" }],
    });
    organization = { ...organization, ...patch };
    return new Response(null, { status: 204 });
  }
  assert.equal(init.method, "GET");
  return Response.json({ key: "TEST2345", version: 22, data: organization });
};
const organizeTool = {
  name: "organize",
  arguments: {
    item_key: "TEST2345",
    add_tags: ["reviewed"],
    add_collections: ["COLL2345"],
  },
};
const organizeEnv = { ZOTERO_API_KEY: "mock", ZOTERO_GROUP_ID: "19" };
const { result: organizeTools } = await rpc("tools/list", {}, organizeEnv);
const organizeSpec = organizeTools.tools.find((t) => t.name === "organize");
assert.equal(organizeSpec.annotations.readOnlyHint, false);
assert.equal(organizeSpec.annotations.idempotentHint, true);
assert.deepEqual(organizeCalls, []);
const { result: badOrganize, error: organizeError } = await rpc(
  "tools/call",
  {
    name: "organize",
    arguments: {
      item_key: "TEST2345",
      add_tags: ["same"],
      remove_tags: ["same"],
    },
  },
  organizeEnv,
);
assert.ok(organizeError?.code === -32602 || badOrganize?.isError);
assert.deepEqual(organizeCalls, []);
const { result: deniedOrganize } = await rpc("tools/call", organizeTool);
assert.equal(deniedOrganize.structuredContent.error, "write_scope_required");
assert.deepEqual(organizeCalls, []);
for (const status of ["updated", "unchanged"]) {
  const { result } = await rpc("tools/call", organizeTool, organizeEnv);
  assert.deepEqual(result.structuredContent, {
    source: "zotero",
    can_add: true,
    status,
    item_key: "TEST2345",
    collections: ["COLL2345"],
    tags: ["Imported", "reviewed"],
  });
}
assert.equal(organizeCalls.filter((c) => c.startsWith("PATCH ")).length, 1);
assert.equal(organization.title, "Example");
