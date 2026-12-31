import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "../src/metadata/identifiers.ts";
import { add } from "../src/operations/add.ts";
import { item } from "../src/zotero/schemas.ts";
import type { Client } from "../src/zotero/client.ts";
import type { z } from "zod";
const doi = "10.1234/example";
const args = {
  identifier: "https://doi.org/10.1234/EXAMPLE",
  tags: ["read"],
  collection: "TEST2345",
};
const cross =
  (title = "Paper") =>
  async () =>
    Response.json({
      message: { DOI: doi, type: "journal-article", title: [title] },
    });
function mock(reply: unknown = { successful: { 0: { key: "TEST2345" } } }) {
  const rows: z.infer<typeof item>[] = [];
  const c: Client = {
    library: { id: "7" },
    async request(path, w) {
      if (!w)
        return Response.json(rows, {
          headers: {
            "Last-Modified-Version": "8",
            "Total-Results": String(rows.length),
          },
        });
      assert.equal(w.version, "8");
      if (reply instanceof Error) throw reply;
      rows.push(item.parse({ key: "TEST2345", data: w.data }));
      return Response.json(reply);
    },
  };
  return { c, rows };
}
test("create once, placement and tags unchanged", async () => {
  const { c, rows } = mock();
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
  const { c, rows } = mock();
  const a = await add(
    c,
    { identifier: "https://arxiv.org/pdf/2401.12345v2.pdf" },
    async () =>
      new Response(
        "<feed><entry><title>New</title><id>http://arxiv.org/abs/2401.12345v2</id></entry></feed>",
      ),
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
  await assert.rejects(add(mock().c, args, cross("")), /missing_title/);
  await assert.rejects(
    add(mock({ failed: { 0: { code: 400 } } }).c, args, cross()),
    /item_rejected/,
  );
  await assert.rejects(add(mock(Error()).c, args, cross()), /write_unknown/);
  await assert.rejects(
    add(mock().c, args, async () => new Response(null, { status: 429 })),
    /metadata_429/,
  );
});
