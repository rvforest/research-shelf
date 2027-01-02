import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "../src/bibliography/identifiers.ts";
import { add } from "../src/operations/add.ts";
import { library } from "./library.ts";
const doi = "10.1234/example";
const args = {
  identifier: "https://doi.org/10.1234/EXAMPLE",
  tags: ["read"],
  collection: "TEST2345",
};
const cross =
  (title = "Paper") =>
  async () => ({ DOI: doi, itemType: "journalArticle", title });
test("create once, placement and tags unchanged", async () => {
  const { c, rows } = library();
  const a = await add(c, args, cross());
  assert.equal(a.status, "created");
  assert.equal(a.warnings.length, 3);
  assert.equal(
    (
      await add(c, { identifier: doi, tags: ["new"] }, async () => {
        throw Error();
      })
    ).status,
    "already_exists",
  );
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].data.tags, [{ tag: "read" }]);
  assert.deepEqual(rows[0].data.collections, ["TEST2345"]);
});
test("arxiv revision conflict, distinct DOI", async () => {
  const { c, rows } = library();
  const a = await add(
    c,
    { identifier: "https://arxiv.org/pdf/2401.12345v2.pdf" },
    async () => ({
      title: "New",
      itemType: "preprint",
      archiveID: "2401.12345v2",
    }),
  );
  assert.equal(a.status, "created");
  assert.equal(rows[0].data.archiveID, "2401.12345v2");
  assert.equal(
    (await add(c, { identifier: "2401.12345v1" }, cross())).status,
    "revision_mismatch",
  );
  assert.equal((await add(c, args, cross())).status, "created");
});
test("fail closed", async () => {
  assert.throws(() => parse("https://localhost/x"));
  await assert.rejects(add(library().c, args, cross("")), /missing_title/);
});

test("duplicate scan stops before resolving or writing on a version change", async () => {
  const { c, writes } = library();
  const offsets: number[] = [];
  c.scanItems = async ({ offset }) => {
    offsets.push(offset);
    return {
      version: String(offset + 1),
      total: 2,
      rows: [{ key: "TEST000" + offset, data: { itemType: "book" } }],
    };
  };
  await assert.rejects(
    add(c, args, async () => {
      throw Error("unexpected lookup");
    }),
    /library_changed/,
  );
  assert.deepEqual(offsets, [0, 1]);
  assert.equal(writes(), 0);
});
