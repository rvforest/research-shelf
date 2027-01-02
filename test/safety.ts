import { resolver } from "../src/metadata/resolver.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { add } from "../src/operations/add.ts";
import { client } from "../src/zotero/client.ts";
import { search } from "../src/operations/search.ts";

const identifier = "10.1234/paper";
const metadata = resolver(async () =>
  Response.json({
    message: { DOI: identifier, type: "journal-article", title: ["Paper"] },
  }),
);
const row = (n: number) => ({
  key: "TEST" + String(n).padStart(4, "0"),
  data: { itemType: "book", title: "Sample" },
});
function page(rows: unknown[], total: string, version = "1") {
  return Response.json(rows, {
    headers: { "Total-Results": total, "Last-Modified-Version": version },
  });
}
async function setup(
  read: (offset: number) => Response,
  post = () => Response.json({ successful: { 0: { key: "NEW23456" } } }),
) {
  let writes = 0;
  const c = await client("mock", async (url, init) => {
    const u = new URL(String(url));
    if (u.pathname === "/keys/current")
      return Response.json({
        userID: 7,
        access: { user: { library: true, write: true } },
      });
    if (init?.method === "POST") {
      writes++;
      return post();
    }
    return read(Number(u.searchParams.get("start")));
  });
  return { c, writes: () => writes };
}
for (const total of ["", " ", "-1", "0x0", "0.0", "0e0", "9007199254740992"]) {
  test("reject invalid totals " + JSON.stringify(total), async () => {
    const { c, writes } = await setup(() => page([], total));
    await assert.rejects(add(c, { identifier }, metadata), /invalid_page/);
    await assert.rejects(search(c, { query: "x" }), /invalid_page/);
    assert.equal(writes(), 0);
  });
}
for (const [name, second, code] of [
  ["version changes", page([row(1)], "2", "2"), "library_changed"],
  ["total changes", page([], "1"), "invalid_page"],
  ["empty intermediate page", page([], "2"), "duplicate_check_incomplete"],
  ["repeated page", page([row(0)], "2"), "invalid_page"],
  [
    "malformed record",
    page([{ ...row(1), data: { itemType: "book", DOI: 42 } }], "2"),
    "invalid_page",
  ],
] as const) {
  test("stop before writing on " + name, async () => {
    const { c, writes } = await setup((offset) =>
      offset ? second : page([row(0)], "2"),
    );
    await assert.rejects(add(c, { identifier }, metadata), new RegExp(code));
    assert.equal(writes(), 0);
  });
}
for (const total of [2000, 2001]) {
  test("scan boundary " + total, async () => {
    const offsets: number[] = [];
    const { c, writes } = await setup((start) => {
      offsets.push(start);
      return page(
        Array.from({ length: 100 }, (_, i) => row(start + i)),
        String(total),
      );
    });
    const result = add(c, { identifier }, metadata);
    if (total === 2000) assert.equal((await result).status, "created");
    else await assert.rejects(result, /duplicate_check_incomplete/);
    assert.deepEqual(
      offsets,
      Array.from({ length: 20 }, (_, i) => i * 100),
    );
    assert.equal(writes(), total === 2000 ? 1 : 0);
  });
}
for (const [status, reason] of [
  [412, "library_changed"],
  [429, "rate_limited"],
  [408, "write_unknown_recheck"],
  [503, "write_unknown_recheck"],
] as const) {
  test("one POST on HTTP " + status, async () => {
    const { c, writes } = await setup(
      () => page([], "0"),
      () => new Response(null, { status }),
    );
    await assert.rejects(add(c, { identifier }, metadata), new RegExp(reason));
    assert.equal(writes(), 1);
  });
}
test("malformed provider metadata never reaches Zotero", async () => {
  const { c, writes } = await setup(() => page([], "0"));
  await assert.rejects(
    add(
      c,
      { identifier },
      resolver(async () =>
        Response.json({
          message: {
            DOI: identifier,
            type: "journal-article",
            title: "not an array",
          },
        }),
      ),
    ),
    /invalid_metadata/,
  );
  assert.equal(writes(), 0);
});

test("match a normalized DOI on the next page without fetching metadata", async () => {
  const { c, writes } = await setup((offset) =>
    offset
      ? page(
          [
            {
              key: "TEST2345",
              data: { itemType: "journalArticle", extra: "DOI: 10.1234/PAPER" },
            },
          ],
          "2",
        )
      : page([row(0)], "2"),
  );
  const result = await add(
    c,
    { identifier: "https://doi.org/10.1234/%50APER" },
    async () => {
      throw Error("unexpected metadata request");
    },
  );
  assert.equal(result.status, "already_exists");
  assert.equal(result.item_key, "TEST2345");
  assert.equal(writes(), 0);
});

test("inconsistent and unreadable write responses require a library check", async () => {
  for (const reply of [
    null,
    {},
    { successful: { 0: { key: "TEST2345" } }, failed: { 0: { code: 400 } } },
    { successful: { 0: { key: "bad" } } },
  ]) {
    const { c, writes } = await setup(
      () => page([], "0"),
      () => Response.json(reply),
    );
    await assert.rejects(
      add(c, { identifier }, metadata),
      /write_unknown_recheck/,
    );
    assert.equal(writes(), 1);
  }
});

test("invalid Atom responses and wrong arXiv revisions do not create records", async () => {
  const { c, writes } = await setup(() => page([], "0"));
  for (const [xml, reason] of [
    ["<feed><entry></feed>", /invalid_xml/],
    ["<feed><entry><title>Example</title></entry></feed>", /invalid_metadata/],
    [
      "<feed><entry><title>Example</title><id>https://arxiv.org/abs/2401.12345v3</id></entry></feed>",
      /revision_mismatch/,
    ],
  ] as const) {
    await assert.rejects(
      add(
        c,
        { identifier: "2401.12345v2" },
        resolver(async (url, init) => {
          assert.equal(new URL(String(url)).hostname, "export.arxiv.org");
          assert.equal(init?.redirect, "error");
          assert.equal(init?.headers, undefined);
          return new Response(xml);
        }),
      ),
      reason,
    );
  }
  assert.equal(writes(), 0);
});

test("a matching URL on the first page cannot mask a later library conflict", async () => {
  const record = {
    itemType: "webpage",
    url: "https://example.org/post",
    title: "Example",
  };
  const { c, writes } = await setup((offset) =>
    offset
      ? page([row(1)], "2", "2")
      : page([{ key: "TEST2345", data: record }], "2"),
  );
  await assert.rejects(add(c, { record }, metadata), /library_changed/);
  assert.equal(writes(), 0);
});
test("reject malformed duplicate pages before an explicit create", async () => {
  const record = { itemType: "report", title: "Example", DOI: identifier };
  const { c, writes } = await setup(() =>
    page([{ ...row(0), data: { itemType: "report", url: 42 } }], "1"),
  );
  await assert.rejects(add(c, { record }, metadata), /invalid_page/);
  assert.equal(writes(), 0);
});

test("definite rejection and transport failure each send one create", async () => {
  for (const [post, reason] of [
    [() => Response.json({ failed: { 0: { code: 400 } } }), /item_rejected/],
    [
      () => {
        throw Error();
      },
      /write_unknown_recheck/,
    ],
    [
      () => Response.json({ successful: { 0: { key: "bad" } } }),
      /write_unknown_recheck/,
    ],
  ] as const) {
    const { c, writes } = await setup(() => page([], "0"), post);
    await assert.rejects(
      add(
        c,
        { record: { itemType: "report", title: "Paper", DOI: identifier } },
        metadata,
      ),
      reason,
    );
    assert.equal(writes(), 1);
  }
});
test("provider throttling prevents creation", async () => {
  const { c, writes } = await setup(() => page([], "0"));
  await assert.rejects(
    add(
      c,
      { identifier },
      resolver(async () => new Response(null, { status: 429 })),
    ),
    /rate_limited/,
  );
  assert.equal(writes(), 0);
});
test("arXiv preserves requested revision", async () => {
  const resolve = resolver(
    async () =>
      new Response(
        "<feed><entry><title>New</title><id>http://arxiv.org/abs/2401.12345v2</id></entry></feed>",
      ),
  );
  assert.equal(
    (await resolve({ kind: "arxiv", value: "2401.12345", revision: "v2" }))
      .archiveID,
    "2401.12345v2",
  );
});
