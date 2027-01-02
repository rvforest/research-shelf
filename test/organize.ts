import assert from "node:assert/strict";
import test from "node:test";
import { Failure } from "../src/errors.ts";
import { fixture } from "../src/fixtures/library.ts";
import { organize } from "../src/operations/organize.ts";
import type {
  Library,
  OrganizationPatch,
  OrganizationSnapshot,
} from "../src/operations/library.ts";
import { client } from "../src/zotero/client.ts";

const item_key = "TEST2345";
const keep = "KEEP2345";
const old = "OLDX2345";
const fresh = "NEWX2345";
const automatic = { tag: "Imported", type: 1 as const, extra: "preserve" };
const initial = {
  version: 13,
  collections: [keep, old],
  tags: [automatic, { tag: "old" }],
};

function memory() {
  let state: OrganizationSnapshot = initial;
  const patches: OrganizationPatch[] = [];
  const checks: string[] = [];
  const library: Library = {
    ...fixture,
    canAdd: true,
    async readOrganization() {
      return state;
    },
    async checkCollection(k) {
      checks.push(k);
      if (k !== fresh) throw new Failure("not_found");
    },
    async patchOrganization(k, patch, version) {
      assert.equal(k, item_key);
      assert.equal(version, state.version);
      patches.push(patch);
      state = { ...state, ...patch, version: version + 1 };
    },
  };
  return { library, patches, checks };
}

test("mixed deltas preserve unmentioned memberships and full automatic tags", async () => {
  const { library, patches, checks } = memory();
  const args = {
    item_key,
    add_collections: [fresh, fresh, keep],
    remove_collections: [old, "NONE2345"],
    add_tags: [" new ", "new", "Imported"],
    remove_tags: ["old", "missing"],
  };
  const result = {
    item_key,
    collections: [keep, fresh],
    tags: ["Imported", "new"],
  };
  assert.deepEqual(await organize(library, args), {
    ...result,
    status: "updated",
  });
  assert.deepEqual(await organize(library, args), {
    ...result,
    status: "unchanged",
  });
  assert.deepEqual(checks, [fresh]);
  assert.deepEqual(patches, [
    { collections: [keep, fresh], tags: [automatic, { tag: "new" }] },
  ]);
});

test("omit untouched fields and preserve exact-case tag identities", async () => {
  const { library, patches, checks } = memory();
  await organize(library, {
    item_key,
    add_tags: ["imported"],
    remove_tags: ["old"],
  });
  assert.deepEqual(patches, [{ tags: [automatic, { tag: "imported" }] }]);
  await organize(library, { item_key, remove_collections: [keep, old] });
  assert.deepEqual(patches[1], { collections: [] });
  assert.deepEqual(checks, []);
});

test("reject missing changes, conflicts, and malformed inputs before library calls", async () => {
  const library: Library = {
    ...fixture,
    canAdd: true,
    async readOrganization() {
      assert.fail("unexpected read");
    },
  };
  for (const args of [
    { item_key },
    { item_key, add_tags: [] },
    { item_key, add_tags: [" "] },
    { item_key, add_tags: ["x\u0000y"] },
    { item_key, add_tags: [" x "], remove_tags: ["x"] },
    { item_key, add_collections: [fresh], remove_collections: [fresh] },
    { item_key, add_collections: ["../items"] },
    { item_key: "invalid", add_tags: ["x"] },
    { item_key, add_tags: Array<string>(31).fill("x") },
    { item_key, add_tags: ["x"], title: "invalid" },
  ])
    await assert.rejects(organize(library, args), { name: "ZodError" });
  await assert.rejects(
    organize(fixture, { item_key, add_tags: ["x"] }),
    /write_scope_required/,
  );
});

test("missing collection aborts a mixed request before any patch", async () => {
  const { library, patches } = memory();
  await assert.rejects(
    organize(library, {
      item_key,
      add_collections: ["NONE2345"],
      add_tags: ["new"],
    }),
    /not_found/,
  );
  assert.equal(patches.length, 0);
});

function mockZotero(
  options: {
    write?: boolean;
    patchStatus?: number;
    patchNetworkFailure?: boolean;
    readBackFailure?: boolean;
    row?: unknown;
    collection?: unknown;
  } = {},
) {
  const calls: string[] = [];
  const payloads: unknown[] = [];
  let patched = false;
  const row = {
    key: item_key,
    version: 13,
    data: {
      itemType: "book",
      title: "Sample",
      collections: [keep],
      tags: [automatic],
    },
  };
  const send: typeof fetch = async (url, init) => {
    const path = new URL(String(url)).pathname;
    calls.push(init?.method + " " + path);
    if (path === "/keys/current")
      return Response.json({
        userID: 7,
        access: {
          user: [],
          groups: { "19": { library: true, write: options.write ?? true } },
        },
      });
    if (path === "/groups/19/collections/" + fresh)
      return Response.json(
        options.collection ?? {
          key: fresh,
          data: { name: "Samples", parentCollection: false },
        },
      );
    assert.equal(path, "/groups/19/items/" + item_key);
    if (init?.method === "PATCH") {
      assert.equal(
        new Headers(init.headers).get("If-Unmodified-Since-Version"),
        "13",
      );
      payloads.push(JSON.parse(String(init.body)));
      if (options.patchNetworkFailure) throw new TypeError("timeout");
      patched = true;
      return new Response(null, { status: options.patchStatus ?? 204 });
    }
    if (patched && options.readBackFailure)
      return new Response(null, { status: 503 });
    return Response.json(
      options.row ??
        (patched
          ? {
              ...row,
              version: 14,
              data: {
                ...row.data,
                collections: [keep, fresh],
                tags: [automatic, { tag: "new" }, { tag: "also-present" }],
              },
            }
          : row),
    );
  };
  return { calls, payloads, open: () => client("mock", send, "19") };
}

test("group-only key patches one item using its version and returns readback state", async () => {
  const { calls, payloads, open } = mockZotero();
  assert.deepEqual(
    await organize(await open(), {
      item_key,
      add_collections: [fresh],
      add_tags: ["new"],
    }),
    {
      status: "updated",
      item_key,
      collections: [keep, fresh],
      tags: ["Imported", "new", "also-present"],
    },
  );
  assert.deepEqual(payloads, [
    { collections: [keep, fresh], tags: [automatic, { tag: "new" }] },
  ]);
  assert.deepEqual(calls, [
    "GET /keys/current",
    "GET /groups/19/items/" + item_key,
    "GET /groups/19/collections/" + fresh,
    "PATCH /groups/19/items/" + item_key,
    "GET /groups/19/items/" + item_key,
  ]);
});

test("conflict and uncertain write outcomes never replay stale arrays", async () => {
  for (const [options, code] of [
    [{ patchStatus: 412 }, /library_changed/],
    [{ patchStatus: 504 }, /write_unknown_recheck/],
    [{ patchStatus: 200 }, /write_unknown_recheck/],
    [{ patchNetworkFailure: true }, /write_unknown_recheck/],
    [{ readBackFailure: true }, /organization_readback_failed/],
  ] as const) {
    const { calls, open } = mockZotero(options);
    await assert.rejects(
      organize(await open(), { item_key, add_tags: ["new"] }),
      code,
    );
    assert.equal(calls.filter((x) => x.startsWith("PATCH")).length, 1);
    assert.equal(
      calls.filter((x) => x.startsWith("GET /groups")).length,
      options && "readBackFailure" in options ? 2 : 1,
    );
  }
});

test("read-only keys and malformed item or collection responses block updates", async () => {
  const denied = mockZotero({ write: false });
  const readOnly = await denied.open();
  await assert.rejects(
    organize(readOnly, { item_key, add_tags: ["new"] }),
    /write_scope_required/,
  );
  await assert.rejects(
    readOnly.patchOrganization(item_key, { tags: [] }, 13),
    /write_scope_required/,
  );
  assert.deepEqual(denied.calls, ["GET /keys/current"]);
  const data = { itemType: "book", collections: [], tags: [automatic] };
  for (const row of [
    { key: item_key, data },
    { key: "NONE2345", version: 13, data },
    { key: item_key, version: 0, data },
    { key: item_key, version: 13, data: { ...data, collections: undefined } },
    {
      key: item_key,
      version: 13,
      data: { ...data, tags: [{ tag: "bad", type: 2 }] },
    },
    { key: item_key, version: 13, data: { ...data, deleted: 1 } },
    { key: item_key, version: 13, data: { ...data, parentItem: "ROOT2345" } },
    { key: item_key, version: 13, data: { ...data, itemType: "attachment" } },
  ]) {
    const { calls, open } = mockZotero({ row });
    await assert.rejects(
      organize(await open(), { item_key, add_tags: ["new"] }),
      /invalid_item|unsupported_record/,
    );
    assert.equal(calls.length, 2);
  }
  const { calls, open } = mockZotero({
    collection: { key: keep, data: { name: "Wrong", parentCollection: false } },
  });
  await assert.rejects(
    organize(await open(), { item_key, add_collections: [fresh] }),
    /invalid_collection/,
  );
  assert.equal(calls.length, 3);
});

test("organize accepts Zotero's full tag length for adds and removals", async () => {
  const { library, patches } = memory();
  const maxLength = "📚".repeat(255);
  await organize(library, { item_key, add_tags: [maxLength] });
  const result = await organize(library, {
    item_key,
    remove_tags: [maxLength],
  });
  assert.equal(result.status, "updated");
  assert.deepEqual(result.tags, ["Imported", "old"]);
  assert.equal(patches.length, 2);

  const tooLong = "a".repeat(256);
  await assert.rejects(
    organize(library, { item_key, add_tags: [tooLong] }),
    /255 characters/,
  );
  await assert.rejects(
    organize(library, { item_key, remove_tags: [tooLong] }),
    /255 characters/,
  );
  assert.equal(patches.length, 2);
});
