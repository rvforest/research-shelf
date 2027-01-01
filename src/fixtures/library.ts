import { Failure } from "../response.ts";
import type { Client } from "../zotero/client.ts";

// Approximate Zotero's Unicode collation for whole tag names in this fixture.
const tagNames = new Intl.Collator("en", { sensitivity: "base" });

/** Synthetic read-only library for credential-free deployments and tests. */
export const fixture: Client = {
  library: { id: "fixture" },
  async request(path, w) {
    if (w) throw new Failure("read_only");
    const row = {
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
    if (path === "/items/" + row.key) return Response.json(row);
    const { pathname, searchParams: p } = new URL(path, "https://example.org");
    const start = Number(p.get("start"));
    const q = (p.get("q") ?? "").toLowerCase();
    function page(rows: unknown[]) {
      return Response.json(rows.slice(start, start + Number(p.get("limit"))), {
        headers: { "Total-Results": String(rows.length) },
      });
    }
    const collections = [
      { key: "ROOT2345", data: { name: "Science", parentCollection: false } },
      {
        key: "COLL2345",
        data: { name: "Astronomy", parentCollection: "ROOT2345" },
      },
    ];
    if (pathname === "/collections") return page(collections);
    if (pathname === "/tags") {
      // Decode the subset of LIKE patterns produced by listTags.
      const literal = q === "0%" ? "0" : q.replace(/\\([\\%_])/g, "$1");
      return page(
        row.data.tags.filter(({ tag }) => tag.toLowerCase().includes(literal)),
      );
    }
    const selected = collections.find(
      ({ key }) => pathname === "/collections/" + key + "/items/top",
    );
    if (!selected && pathname !== "/items/top") throw new Failure("zotero_404");
    const hit =
      (!selected || row.data.collections.includes(selected.key)) &&
      p
        .getAll("tag")
        .every((value) =>
          row.data.tags.some(
            ({ tag }) =>
              tagNames.compare(tag, value.replace(/^\\-/, "-")) === 0,
          ),
        ) &&
      JSON.stringify(row.data).toLowerCase().includes(q);
    return page(hit ? [row] : []);
  },
};
