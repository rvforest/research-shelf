import test from "node:test";
import assert from "node:assert/strict";
import { client } from "../src/zotero/client.ts";
import { fixture } from "../src/fixtures/library.ts";
import { get } from "../src/operations/get.ts";
import { search } from "../src/operations/search.ts";
test("fixture and validation", async () => {
  assert.equal((await search(fixture, { query: "telescope" })).total, 1);
  assert.equal(
    (await get(fixture, "TEST2345")).metadata.tags?.[0].tag,
    "example",
  );
  await assert.rejects(search(fixture, { query: "x", limit: 51 }));
  await assert.rejects(get(fixture, "../keys"));
});
test("personal scope and explicit page", async () => {
  const c = await client("mock", async (url, init) => {
    assert.equal(init?.redirect, "error");
    if (String(url).endsWith("/keys/current"))
      return Response.json({ userID: 7, access: { user: { library: true } } });
    const { pathname, searchParams } = new URL(String(url));
    assert.equal(pathname, "/users/7/items/top");
    assert.equal(searchParams.get("q"), "t");
    assert.equal(searchParams.get("qmode"), "everything");
    assert.equal(searchParams.get("limit"), "1");
    assert.equal(searchParams.get("start"), "3");
    return Response.json(
      [{ key: "TEST2345", data: { title: "t", itemType: "book" } }],
      {
        headers: { "Total-Results": "6" },
      },
    );
  });
  assert.equal(
    (await search(c, { query: "t", mode: "everything", limit: 1, offset: 3 }))
      .next_offset,
    4,
  );
});
test("reject missing scope and surface 429", async () => {
  await assert.rejects(
    client("mock", async () =>
      Response.json({
        userID: 7,
        access: { user: { library: false, write: true } },
      }),
    ),
    /personal_library_required/,
  );
  await assert.rejects(
    client(
      "mock",
      async () =>
        new Response(null, { status: 429, headers: { "Retry-After": "7" } }),
    ),
    { retry: 7 },
  );
});
test("scope and create-only transport", async () => {
  for (const write of [false, true]) {
    let posts = 0;
    const c = await client("mock", async (url, init) => {
      if (String(url).endsWith("/keys/current"))
        return Response.json({
          userID: 7,
          access: { user: { library: true, write } },
        });
      assert.equal(String(url), "https://api.zotero.org/users/7/items");
      assert.equal(init?.method, "POST");
      assert.equal(
        new Headers(init?.headers).get("If-Unmodified-Since-Version"),
        "8",
      );
      assert.deepEqual(JSON.parse(String(init?.body)), [{ title: "sample" }]);
      posts++;
      return Response.json({});
    });
    const body = { data: { title: "sample" }, version: "8" };
    assert.equal(c.canAdd, write);
    assert.throws(() => c.request("/items/TEST2345", body));
    assert.throws(() =>
      c.request("/items", { ...body, data: { key: "TEST2345" } }),
    );
    if (write) await c.request("/items", body);
    else assert.throws(() => c.request("/items", body));
    assert.equal(posts, Number(write));
  }
});

test("require boolean permissions and matching bibliographic records", async () => {
  await assert.rejects(
    client("mock", async () =>
      Response.json({
        userID: 7,
        access: { user: { library: "false", write: true } },
      }),
    ),
    /personal_library_required/,
  );
  for (const [key, itemType, reason] of [
    ["TEST2346", "book", /invalid_item/],
    ["TEST2345", "attachment", /unsupported_record/],
    ["TEST2345", null, /invalid_item/],
  ] as const) {
    await assert.rejects(
      get(
        {
          ...fixture,
          request: async () => Response.json({ key, data: { itemType } }),
        },
        "TEST2345",
      ),
      reason,
    );
  }
});
