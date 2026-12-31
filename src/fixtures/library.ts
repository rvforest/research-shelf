import { Failure } from "../response.ts";
import type { Client } from "../zotero/client.ts";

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
        tags: [{ tag: "example" }],
        abstractNote: "Synthetic data only.",
      },
    };
    if (path === "/items/" + row.key) return Response.json(row);
    if (!path.startsWith("/items/top?")) throw new Failure("zotero_404");
    const p = new URLSearchParams(path.split("?")[1]);
    const hit = JSON.stringify(row.data)
      .toLowerCase()
      .includes((p.get("q") ?? "").toLowerCase());
    return Response.json(hit && p.get("start") === "0" ? [row] : [], {
      headers: { "Total-Results": hit ? "1" : "0" },
    });
  },
};
