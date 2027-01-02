import { Failure } from "../errors.ts";
import type { Library, Pagination } from "../operations/library.ts";

// Approximate Zotero's Unicode collation for whole tag names in this fixture.
const tagNames = new Intl.Collator("en", { sensitivity: "base" });

/** Synthetic read-only library for credential-free deployments and tests. */
export const fixture: Library = {
  canAdd: false,
  itemLink: (key) => "https://example.org/items/" + key,
  async getItem(key) {
    const row = sample();
    if (key !== row.key) throw new Failure("not_found");
    return row;
  },
  async readOrganization() {
    throw new Failure("write_scope_required");
  },
  async checkCollection(key) {
    if (!collections.some((c) => c.key === key)) throw new Failure("not_found");
  },
  async patchOrganization() {
    throw new Failure("write_scope_required");
  },
  async listCollections(args) {
    return page(collections, args);
  },
  async listTags(args) {
    const q = args.query?.toLowerCase() ?? "";
    return page(
      sample()
        .data.tags.map((t) => t.tag)
        .filter((t) => t.toLowerCase().includes(q)),
      args,
    );
  },
  async searchItems(args) {
    const row = sample();
    const { collection, tags, query } = args;
    if (collection && !collections.some((c) => c.key === collection))
      throw new Failure("not_found");
    const hit =
      (!collection || row.data.collections.includes(collection)) &&
      (tags ?? []).every((value) =>
        row.data.tags.some(({ tag }) => tagNames.compare(tag, value) === 0),
      ) &&
      JSON.stringify(row.data)
        .toLowerCase()
        .includes(query?.toLowerCase() ?? "");
    return page(hit ? [row] : [], args);
  },
  async scanItems(args) {
    return { ...page([sample()], args), version: "1" };
  },
  async createItem() {
    throw new Failure("write_scope_required");
  },
};
function page<T>(rows: T[], { offset, limit }: Pagination) {
  return { rows: rows.slice(offset, offset + limit), total: rows.length };
}
const collections = [
  { key: "ROOT2345", name: "Science", parentKey: null },
  { key: "COLL2345", name: "Astronomy", parentKey: "ROOT2345" },
];
function sample() {
  return {
    key: "TEST2345",
    data: {
      title: "Synthetic telescope observations",
      itemType: "journalArticle",
      date: "2025",
      creators: [{ name: "Fixture Lab", creatorType: "author" }],
      collections: ["COLL2345"],
      tags: [{ tag: "example" }, { tag: "-review" }, { tag: "100%_ready" }],
      abstractNote: "Synthetic data only.",
    },
  };
}
