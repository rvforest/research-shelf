import assert from "node:assert/strict";
import { fixture } from "../src/fixtures/library.ts";
import type { Library } from "../src/operations/library.ts";
import type { StoredItem } from "../src/bibliography/model.ts";

export function library(initial: StoredItem["data"][] = []) {
  const rows: {
    key: string;
    data: StoredItem["data"] & { collections?: string[] };
  }[] = initial.map((data, i) => ({ key: "TEST000" + i, data }));
  let writes = 0;
  const c: Library = {
    ...fixture,
    canAdd: true,
    async scanItems({ offset, limit }) {
      return {
        rows: rows.slice(offset, offset + limit),
        total: rows.length,
        version: "8",
      };
    },
    async createItem({ record, tags, collection }, version) {
      writes++;
      assert.equal(version, "8");
      const key = "TEST000" + rows.length;
      const data = {
        ...record,
        tags: tags.map((tag) => ({ tag })),
        collections: collection ? [collection] : [],
      };
      rows.push({ key, data });
      return key;
    },
  };
  return { c, rows, writes: () => writes };
}
