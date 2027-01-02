import assert from "node:assert/strict";
import test from "node:test";
import { client } from "../src/zotero/client.ts";
import { add } from "../src/operations/add.ts";
import { listCollections, listTags } from "../src/operations/browse.ts";
import { get } from "../src/operations/get.ts";
import { search } from "../src/operations/search.ts";

test("a group-only grant scopes discovery, duplicate checks, creation and links", async () => {
  const paths: string[] = [];
  const record = {
    itemType: "webpage",
    title: "Sample",
    url: "https://example.org/sample",
  };
  const row = { key: "TEST2345", data: record };
  let writes = 0;
  const c = await client(
    "mock",
    async (url, init) => {
      const u = new URL(String(url));
      paths.push(u.pathname);
      if (u.pathname === "/keys/current")
        return Response.json({
          userID: 7,
          access: {
            user: [],
            groups: { "19": { library: true, write: true } },
          },
        });
      assert.ok(u.pathname.startsWith("/groups/19/"));
      if (init?.method === "POST") {
        assert.equal(u.pathname, "/groups/19/items");
        assert.equal(
          new Headers(init.headers).get("If-Unmodified-Since-Version"),
          "42",
        );
        assert.equal(++writes, 1);
        return Response.json({ successful: { 0: { key: row.key } } });
      }
      if (u.pathname.endsWith("/" + row.key)) return Response.json(row);
      const rows = writes && u.pathname.endsWith("/items/top") ? [row] : [];
      return Response.json(rows, {
        headers: {
          "Total-Results": String(rows.length),
          "Last-Modified-Version": "42",
        },
      });
    },
    "19",
  );
  assert.equal(c.canAdd, true);
  await listCollections(c, {});
  await listTags(c, {});
  await search(c, { collection: "COLL2345" });
  const noFetch = async () => {
    throw new Error("explicit record must not fetch");
  };
  const created = await add(c, { record }, noFetch);
  const duplicate = await add(c, { record }, noFetch);
  assert.equal(created.status, "created");
  assert.equal(duplicate.status, "already_exists");
  for (const result of [created, duplicate])
    assert.equal(
      result.link,
      "https://www.zotero.org/groups/19/items/TEST2345",
    );
  await get(c, row.key);
  assert.deepEqual(paths, [
    "/keys/current",
    "/groups/19/collections",
    "/groups/19/tags",
    "/groups/19/collections/COLL2345/items/top",
    "/groups/19/items/top",
    "/groups/19/items",
    "/groups/19/items/top",
    "/groups/19/items/TEST2345",
  ]);
});

test("missing, denied, wrong or wildcard grants cannot select a group", async () => {
  for (const groups of [
    [],
    { "20": { library: true } },
    { "19": { library: false, write: true } },
    { all: { library: true, write: true } },
  ]) {
    await assert.rejects(
      client(
        "mock",
        async (url) => {
          assert.ok(String(url).endsWith("/keys/current"));
          return Response.json({
            userID: 7,
            access: { user: { library: true, write: true }, groups },
          });
        },
        "19",
      ),
      /group_library_required/,
    );
  }
  const c = await client(
    "mock",
    async () =>
      Response.json({
        userID: 7,
        access: { groups: { "19": { library: true, write: false } } },
      }),
    "19",
  );
  assert.equal(c.canAdd, false);
  await assert.rejects(
    c.createItem(
      { record: { itemType: "book", title: "Example" }, tags: [] },
      "42",
    ),
    /write_scope_required/,
  );
});

test("invalid group IDs fail before network and group-only keys require explicit targeting", async () => {
  for (const group of [
    "",
    "0",
    "-1",
    "01",
    " 19",
    "19/../items",
    "1e3",
    "9007199254740992",
  ])
    await assert.rejects(
      client(
        "mock",
        async () => {
          throw new Error("unexpected fetch");
        },
        group,
      ),
      /invalid_group_id/,
    );
  await assert.rejects(
    client("mock", async () =>
      Response.json({
        userID: 7,
        access: { user: [], groups: { "19": { library: true } } },
      }),
    ),
    /personal_library_required/,
  );
});
