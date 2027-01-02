import test from "node:test";
import assert from "node:assert/strict";
import { client } from "../src/zotero/client.ts";
import { fixture } from "../src/fixtures/library.ts";
import { add } from "../src/operations/add.ts";
import { get } from "../src/operations/get.ts";
import { search } from "../src/operations/search.ts";

const data = {
  itemType: "case",
  caseName: "Example",
  url: "https://example.org/",
};
const row = {
  key: "TEST2345",
  data: { ...data, version: 4, relations: {}, privateField: "omit" },
};
const open = () =>
  client("mock", async (url) => {
    if (String(url).endsWith("/keys/current"))
      return Response.json({ userID: 7, access: { user: { library: true } } });
    if (String(url).includes("/items/top"))
      return Response.json([row], {
        headers: { "Total-Results": "1", "Last-Modified-Version": "8" },
      });
    return Response.json(row);
  });
test("search uses the type-specific title", async () => {
  assert.equal((await search(await open(), {})).items[0].title, data.caseName);
});
test("get exposes bibliographic fields only", async () => {
  assert.deepEqual((await get(await open(), row.key)).metadata, data);
});
test("direct imports reject read-only access before resolving identifiers", async () => {
  let calls = 0;
  const denied = {
    ...fixture,
    async scanItems() {
      calls++;
      throw Error("unexpected scan");
    },
  };
  await assert.rejects(
    add(denied, { identifier: "10.1234/example" }, async () => {
      calls++;
      throw Error();
    }),
    /write_scope_required/,
  );
  assert.equal(calls, 0);
});
