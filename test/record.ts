import test from "node:test";
import assert from "node:assert/strict";
import { add, input } from "../src/operations/add.ts";
import { canonicalUrl } from "../src/metadata/identity.ts";
import { bibliographicTypes } from "../src/zotero/types.generated.ts";
import type { Client } from "../src/zotero/client.ts";

const url = "https://Example.org:443/articles/../%7epost?q=1#part";
const blog = {
  itemType: "blogPost",
  title: "Synthetic post",
  url,
  blogTitle: "Example",
};
const doi = "10.1234/example";
const journal = {
  itemType: "journalArticle",
  title: "Synthetic paper",
  DOI: doi,
};
const preprint = {
  itemType: "preprint",
  title: "Draft",
  repository: "arXiv",
  archiveID: "2401.12345v2",
};
const noProvider = async () => {
  throw Error("unexpected external request");
};
function library(initial: object[] = [], reply?: unknown) {
  const rows = initial.map((data, i) => ({ key: "TEST000" + i, data }));
  let writes = 0;
  const c: Client = {
    library: { id: "7" },
    async request(path, write) {
      if (write) {
        writes++;
        assert.equal(path, "/items");
        assert.equal(write.version, "8");
        const key = "TEST000" + rows.length;
        rows.push({ key, data: write.data });
        return Response.json(reply ?? { successful: { 0: { key } } });
      }
      assert.match(path, /^\/items\/top\?/);
      return Response.json(rows, {
        headers: {
          "Last-Modified-Version": "8",
          "Total-Results": String(rows.length),
        },
      });
    },
  };
  return { rows, writes: () => writes, c };
}
test("record imports preserve supplied fields and placement without URL fetches", async () => {
  const { c, rows, writes } = library();
  const record = {
    ...blog,
    creators: [
      { creatorType: "author", name: "Example Lab" },
      { creatorType: "commenter", firstName: "A", lastName: "Tester" },
    ],
  };
  const result = await add(
    c,
    { record, tags: ["test"], collection: "COLL2345" },
    noProvider,
  );
  assert.equal(result.status, "created");
  assert.deepEqual(
    result.warnings.map((x) => x.field),
    ["date", "abstractNote"],
  );
  const repeat = await add(
    c,
    {
      record: {
        ...blog,
        url: "https://example.org/~post?q=1#part",
        title: "Changed",
      },
      tags: ["unused"],
    },
    noProvider,
  );
  assert.equal(repeat.status, "already_exists");
  assert.equal(repeat.item_key, result.item_key);
  assert.equal(writes(), 1);
  assert.deepEqual(rows[0].data, {
    ...record,
    tags: [{ tag: "test" }],
    collections: ["COLL2345"],
  });
});
test("all top-level schema types accept their own title and primary creator", async () => {
  assert.equal(Object.keys(bibliographicTypes).length, 37);
  for (const [itemType, t] of Object.entries(bibliographicTypes)) {
    const record = {
      itemType,
      [t.title]: "Example",
      url,
      creators: [{ creatorType: t.roles[0], name: "Example" }],
    };
    const { c, rows } = library();
    const saved = await add(c, { record }, noProvider);
    assert.equal(saved.title, "Example");
    assert.deepEqual(rows[0].data, { ...record, tags: [], collections: [] });
  }
});
test("book ISBN and report fields are metadata, not identities", async () => {
  const { c } = library();
  for (const record of [
    {
      itemType: "book",
      ISBN: "978-0-306-40615-7",
      publisher: "Press",
      title: "Book",
      url,
    },
    {
      itemType: "bookSection",
      ISBN: "978-0-306-40615-7",
      bookTitle: "Book",
      title: "Chapter",
      url: url + "2",
    },
    {
      itemType: "report",
      title: "Report",
      institution: "Institute",
      reportNumber: "17",
      url: url + "3",
    },
    { itemType: "webpage", title: "Site", websiteTitle: "Web", url: url + "4" },
  ])
    assert.equal((await add(c, { record }, noProvider)).status, "created");
});
test("reject invalid sources, roles, fields and control data with field errors", () => {
  for (const args of [{}, { identifier: doi, record: blog }]) {
    const result = input.safeParse(args);
    assert.ok(!result.success);
    assert.match(result.error.message, /exactly one/);
  }
  const invalid = [
    ...["note", "attachment", "annotation", "bogus", "constructor"].map(
      (itemType) => ({ ...blog, itemType }),
    ),
    ...[
      "itemKey",
      "key",
      "version",
      "parentItem",
      "deleted",
      "inPublications",
      "relations",
      "collections",
      "tags",
      "dateAdded",
      "dateModified",
      "library",
      "children",
      "publisher",
      "unknown",
      "constructor",
    ].map((name) => ({ ...blog, [name]: "value" })),
    { ...blog, title: "  " },
    { ...blog, blogTitle: 42 },
    { ...blog, blogTitle: {} },
    { ...blog, creators: [{ creatorType: "editor", name: "Wrong role" }] },
    ...[
      {},
      { name: "Both", lastName: "Fields" },
      { lastName: "" },
      { firstName: "A" },
      { name: "Group", id: 5 },
    ].map((fields) => ({
      ...blog,
      creators: [{ creatorType: "author", ...fields }],
    })),
    { itemType: "book", title: "Book", ISBN: "9780306406157" },
    { ...journal, DOI: "invalid", url },
    { ...journal, url: "https://doi.org/10.1234/another" },
    { ...preprint, url: "https://arxiv.org/abs/2401.12345v3" },
    { ...preprint, archiveID: "bad", url },
    { ...blog, extra: "DOI: invalid" },
    ...[
      "",
      "ftp://example.org",
      "https://user:pass@example.org",
      "https://x/%GG",
      "/relative",
      "https://x/a b",
    ].map((url) => ({ ...blog, url })),
  ];
  for (const record of invalid) {
    const result = input.safeParse({ record });
    assert.ok(!result.success, JSON.stringify(record));
    assert.equal(result.error.issues[0].path[0], "record");
  }
});
test("conservative URL comparison preserves meaningful distinctions", () => {
  assert.equal(canonicalUrl("HTTP://EXAMPLE.ORG:80"), "http://example.org/");
  assert.equal(
    canonicalUrl("https://EXAMPLE.org/a/./b/%41%2f"),
    "https://example.org/a/b/A%2F",
  );
  for (const [a, b] of [
    ["a", "A"],
    ["a", "a/"],
    ["a%2Fb", "a/b"],
    ["?x=1", "?x=2"],
    ["?a&b", "?b&a"],
    ["?q=+", "?q=%20"],
    ["#a", "#b"],
    ["", "?"],
  ]) {
    assert.notEqual(
      canonicalUrl("https://x/" + a),
      canonicalUrl("https://x/" + b),
    );
  }
  assert.notEqual(canonicalUrl("http://x"), canonicalUrl("https://x"));
});
test("DOI and arXiv match across both input forms, including revisions", async () => {
  const { c, writes } = library();
  for (const record of [journal, preprint]) {
    assert.equal((await add(c, { record }, noProvider)).status, "created");
  }
  for (const identifier of [
    "https://doi.org/10.1234/EXAMPLE",
    "arXiv:2401.12345",
    "https://arxiv.org/pdf/2401.12345v2.pdf",
  ]) {
    assert.equal(
      (await add(c, { identifier }, noProvider)).status,
      "already_exists",
    );
  }
  assert.equal(
    (
      await add(
        c,
        { record: { ...preprint, archiveID: "2401.12345v1" } },
        noProvider,
      )
    ).status,
    "revision_mismatch",
  );
  assert.equal(
    (
      await add(
        c,
        { record: { ...journal, DOI: doi.toUpperCase(), url } },
        noProvider,
      )
    ).status,
    "already_exists",
  );
  assert.equal(writes(), 2);
});
test("ambiguous and conflicting identities stop without a write", async () => {
  for (const [rows, reason] of [
    [[{ ...journal, url, DOI: "10.1234/other" }], /identifier_conflict/],
    [[{ ...preprint, url }], /identifier_conflict/],
    [[journal, blog], /ambiguous_identity/],
    [[{ ...journal, extra: "DOI: 10.1234/other" }], /identifier_conflict/],
  ] as const) {
    const { c, writes } = library([...rows]);
    await assert.rejects(
      add(c, { record: { ...journal, url } }, noProvider),
      reason,
    );
    assert.equal(writes(), 0);
  }
});
test("malformed write reply does not lead to a second POST", async () => {
  const { c, writes } = library([], { successful: { 0: { key: "bad" } } });
  await assert.rejects(
    add(c, { record: blog }, noProvider),
    /write_unknown_recheck/,
  );
  assert.equal(writes(), 1);
});

test("a preprint and journal article sharing only a URL are not interchangeable", async () => {
  const { c, writes } = library([{ ...preprint, url }]);
  await assert.rejects(
    add(
      c,
      { record: { itemType: "journalArticle", title: "Journal", url } },
      noProvider,
    ),
    /identifier_conflict/,
  );
  assert.equal(writes(), 0);
});
test("a non-arXiv repository number does not identify an arXiv paper", () => {
  assert.equal(
    input.safeParse({ record: { ...preprint, repository: "Other archive" } })
      .success,
    false,
  );
});
test("an explicit record must resolve to a unique library item", async () => {
  const { c, writes } = library([journal, journal]);
  await assert.rejects(
    add(c, { record: journal }, noProvider),
    /ambiguous_identity/,
  );
  assert.equal(writes(), 0);
});
test("unrelated query strings do not collapse distinct posts", async () => {
  const { c, writes } = library([blog]);
  const result = await add(
    c,
    { record: { ...blog, url: url.replace("q=1", "q=2") } },
    noProvider,
  );
  assert.equal(result.status, "created");
  assert.equal(writes(), 1);
});
test("record and identifier requests both respect arXiv URLs and Extra", async () => {
  const { c, writes } = library([
    { ...preprint, archiveID: "", extra: "arXiv: 2401.12345v2" },
  ]);
  const args = {
    record: {
      itemType: "preprint",
      title: "Draft",
      url: "https://arxiv.org/abs/2401.12345v2",
    },
  };
  assert.equal((await add(c, args, noProvider)).status, "already_exists");
  assert.equal(
    (await add(c, { identifier: "2401.12345v1" }, noProvider)).status,
    "revision_mismatch",
  );
  assert.equal(writes(), 0);
});

test("a URL alone cannot merge records with contradictory DOIs", async () => {
  const { c, writes } = library([{ ...journal, url, DOI: "10.1234/other" }]);
  await assert.rejects(
    add(c, { record: { ...journal, url } }, noProvider),
    /identifier_conflict/,
  );
  assert.equal(writes(), 0);
});
