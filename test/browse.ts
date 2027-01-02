import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "../src/fixtures/library.ts";
import { client } from "../src/zotero/client.ts";
import { listCollections, listTags } from "../src/operations/browse.ts";
import { search } from "../src/operations/search.ts";

function page(rows: unknown[], total = rows.length) {
  return Response.json(rows, { headers: { "Total-Results": String(total) } });
}

async function mock(response: () => Response) {
  const urls: URL[] = [];
  const c = await client("mock", async (url, init) => {
    assert.equal(init?.method, "GET");
    const u = new URL(String(url));
    if (u.pathname === "/keys/current")
      return Response.json({ userID: 7, access: { user: { library: true } } });
    urls.push(u);
    return response();
  });
  return { c, urls };
}

test("flat collection pages include nullable parents and only direct members match", async () => {
  assert.deepEqual(await listCollections(fixture, { limit: 1 }), {
    collections: [
      { collection_key: "ROOT2345", name: "Science", parent_key: null },
    ],
    total: 2,
    next_offset: 1,
  });
  assert.deepEqual(await listCollections(fixture, { offset: 1 }), {
    collections: [
      { collection_key: "COLL2345", name: "Astronomy", parent_key: "ROOT2345" },
    ],
    total: 2,
    next_offset: null,
  });
  assert.equal((await search(fixture, { collection: "ROOT2345" })).total, 0);
  const args = {
    collection: "COLL2345",
    tags: ["example", "-review"],
    query: "telescope",
  };
  assert.equal((await search(fixture, args)).total, 1);
  assert.equal(
    (await search(fixture, { ...args, query: "unrelated" })).total,
    0,
  );
  assert.equal(
    (await search(fixture, { ...args, tags: ["example", "missing"] })).total,
    0,
  );
  assert.equal((await search(fixture, { tags: ["exam"] })).total, 0);
  assert.equal((await search(fixture, { tags: ["example"] })).total, 1);
});

test("collection and tag endpoints request one bounded page and discard counts", async () => {
  const { c, urls } = await mock(() =>
    page(
      [
        {
          key: "COLL2345",
          data: { name: "Lab", parentCollection: false },
          meta: { numItems: 99 },
        },
      ],
      3,
    ),
  );
  const result = await listCollections(c, { limit: 1, offset: 1 });
  assert.deepEqual(result, {
    collections: [
      { collection_key: "COLL2345", name: "Lab", parent_key: null },
    ],
    total: 3,
    next_offset: 2,
  });
  assert.equal(urls.length, 1);
  assert.equal(urls[0].pathname, "/users/7/collections");
  assert.deepEqual(Object.fromEntries(urls[0].searchParams), {
    limit: "1",
    start: "1",
  });
  const tags = await mock(() =>
    page([{ tag: "A+B & C", meta: { numItems: 3 } }], 7),
  );
  assert.deepEqual(
    await listTags(tags.c, { query: "+B &", limit: 2, offset: 3 }),
    { tags: ["A+B & C"], total: 7, next_offset: 4 },
  );
  assert.equal(tags.urls.length, 1);
  assert.equal(tags.urls[0].pathname, "/users/7/tags");
  assert.deepEqual(Object.fromEntries(tags.urls[0].searchParams), {
    q: "+B &",
    qmode: "contains",
    start: "3",
    limit: "2",
  });
});

test("text and whole tag names use the collection route and repeated encoded AND terms", async () => {
  const { c, urls } = await mock(() => page([]));
  const tags = ["two words", "-review", "A+B &tag=x", "%7C%7C", "#測試"];
  await search(c, { collection: "COLL2345", tags, query: "stars" });
  assert.equal(urls.length, 1);
  const { pathname, searchParams: p } = urls[0];
  assert.equal(pathname, "/users/7/collections/COLL2345/items/top");
  assert.deepEqual(p.getAll("tag"), [
    "two words",
    "\\-review",
    ...tags.slice(2),
  ]);
  assert.equal(p.get("q"), "stars");
  assert.equal(p.get("qmode"), "titleCreatorYear");
  assert.equal(p.get("itemType"), "-attachment || note || annotation");
});

test("empty library and no text use defaults without quick search parameters", async () => {
  const { c, urls } = await mock(() => page([]));
  const empty = { total: 0, next_offset: null };
  assert.deepEqual(await search(c, {}), { items: [], ...empty });
  assert.deepEqual(await listCollections(c, {}), { collections: [], ...empty });
  assert.deepEqual(await listTags(c, {}), { tags: [], ...empty });
  assert.deepEqual(await search(c, { tags: ["x"] }), { items: [], ...empty });
  assert.equal(urls.length, 4);
  for (const { searchParams: p } of urls) {
    assert.equal(p.get("limit"), "10");
    assert.equal(p.get("start"), "0");
    assert.ok(!p.has("q") && !p.has("qmode"));
  }
  assert.equal(urls[0].pathname, "/users/7/items/top");
  assert.equal(urls[3].searchParams.get("tag"), "x");
  assert.deepEqual(await listTags(fixture, { offset: 20 }), {
    tags: [],
    total: null,
    next_offset: null,
  });
});

test("ambiguous literals and invalid filters fail before any page request", async () => {
  const { c, urls } = await mock(() => page([]));
  for (const tag of ["a || b", "a||b", "\\-review"])
    await assert.rejects(search(c, { tags: [tag] }), /Whole-name tag filters/);
  for (const input of [
    { query: " " },
    { collection: "../items" },
    { tags: [] },
    { tags: [""] },
    { tags: [" -x"] },
    { tags: ["x\nb"] },
    { tags: ["x".repeat(101)] },
    { tags: Array<string>(31).fill("x") },
  ]) {
    await assert.rejects(search(c, input));
  }
  await assert.rejects(listTags(c, { query: " " }));
  for (const read of [listCollections, listTags, search]) {
    for (const input of [
      { limit: 0 },
      { offset: -1 },
      { limit: 51 },
      { offset: 1000001 },
      { limit: 1.5 },
    ])
      await assert.rejects(read(c, input));
  }
  assert.equal(urls.length, 0);
});

test("reject malformed provider rows, incomplete pages and inconsistent totals", async () => {
  for (const row of [
    { key: "bad", data: { name: "Lab", parentCollection: false } },
    { key: "COLL2345", data: { name: "Lab", parentCollection: true } },
    { key: "COLL2345", data: { name: "", parentCollection: false } },
  ]) {
    const { c } = await mock(() => page([row]));
    await assert.rejects(listCollections(c, {}), /invalid_page/);
  }
  for (const reply of [
    () => page([{ tag: 2 }]),
    () => page([{ tag: " " }]),

    () => page([], 2),
    () => page([{ tag: "a" }, { tag: "b" }]),
    () => Response.json([]),
  ]) {
    const { c } = await mock(reply);
    await assert.rejects(listTags(c, { limit: 1 }), /invalid_page/);
  }
});

test("missing collection and rate limits propagate without fallback or retries", async () => {
  const { c, urls } = await mock(() => new Response(null, { status: 404 }));
  await assert.rejects(search(c, { collection: "NONE2345" }), /not_found/);
  assert.equal(urls.length, 1);
  for (const read of [listCollections, listTags]) {
    const limited = await mock(
      () =>
        new Response(null, { status: 429, headers: { "Retry-After": "42" } }),
    );
    await assert.rejects(read(limited.c, {}), {
      message: "rate_limited",
      retry: 42,
    });
    assert.equal(limited.urls.length, 1);
  }
});

test("tag discovery escapes LIKE syntax before Zotero counts and pages", async () => {
  for (const [query, expected] of [
    ["100%", "100\\%"],
    ["a_b", "a\\_b"],
    ["\\%_", "\\\\\\%\\_"],
    ["0", "0%"],
    ["0%", "0\\%"],
  ] as const) {
    const { c, urls } = await mock(() => page([{ tag: query }], 3));
    assert.deepEqual(await listTags(c, { query, limit: 1, offset: 1 }), {
      tags: [query],
      total: 3,
      next_offset: 2,
    });
    assert.equal(urls.length, 1);
    assert.equal(urls[0].searchParams.get("q"), expected);
  }
});

test("fixture distinguishes literal tag substrings from whole-name item filters", async () => {
  for (const query of ["%", "_", "0", "100%"]) {
    assert.deepEqual(await listTags(fixture, { query }), {
      tags: ["100%_ready"],
      total: 1,
      next_offset: null,
    });
  }
  assert.equal((await listTags(fixture, { query: "0%_r" })).total, 1);
  assert.equal((await listTags(fixture, { query: "0%_x" })).total, 0);
  assert.equal(
    (await search(fixture, { tags: ["ÉXAMPLE", "-RéVIEW"] })).total,
    1,
  );
  assert.equal((await search(fixture, { tags: ["ÉXAM"] })).total, 0);
});

test("tag pages recover when Zotero undercounts a nonempty result", async () => {
  const rows = ["sample-alpha", "sample-beta"].map((tag) => ({
    tag,
    links: {
      self: {
        href: "https://example.org/tags/" + tag,
        type: "application/json",
      },
    },
    meta: { type: 0, numItems: 1 },
  }));
  const { c, urls } = await mock(() => page(rows, 0));
  assert.deepEqual(await listTags(c, { limit: 5 }), {
    tags: ["sample-alpha", "sample-beta"],
    total: 2,
    next_offset: null,
  });
  assert.deepEqual(
    await listTags(c, { query: "sample", limit: 2, offset: 3 }),
    {
      tags: ["sample-alpha", "sample-beta"],
      total: null,
      next_offset: 5,
    },
  );
  assert.equal(urls.length, 2);
});

test("a full tag page at the reported total can hide the last tag", async () => {
  const { c, urls } = await mock(() => {
    const offset = Number(urls.at(-1)?.searchParams.get("start"));
    const rows = Array.from({ length: Math.min(10, 111 - offset) }, (_, i) => ({
      tag: "sample-" + (offset + i),
    }));
    return page(rows, 110);
  });
  const first = await listTags(c, { offset: 100 });
  assert.equal(first.tags.length, 10);
  assert.equal(first.total, null);
  assert.equal(first.next_offset, 110);
  assert.deepEqual(await listTags(c, { offset: first.next_offset }), {
    tags: ["sample-110"],
    total: 111,
    next_offset: null,
  });
  assert.equal(urls.length, 2);
});

test("an empty tag page beyond an undercount keeps the total unknown", async () => {
  const { c, urls } = await mock(() => {
    const offset = Number(urls.at(-1)?.searchParams.get("start"));
    return page(
      Array.from({ length: 120 - offset }, (_, i) => ({
        tag: "sample-" + (offset + i),
      })),
      109,
    );
  });
  const full = await listTags(c, { offset: 110 });
  assert.equal(full.total, null);
  assert.equal(full.next_offset, 120);
  assert.deepEqual(await listTags(c, { offset: full.next_offset }), {
    tags: [],
    total: null,
    next_offset: null,
  });
  assert.equal(urls.length, 2);
});
