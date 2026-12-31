import { z } from "zod";
import {
  Failure,
  key,
  readPage,
  decode,
  item,
  type Client,
  type ItemData,
} from "./zotero.ts";
export const query = z.strictObject({
  query: z.string().trim().min(1).max(250),
  limit: z.number().int().min(1).max(50).default(10),
  offset: z.number().int().min(0).max(1000000).default(0),
  mode: z.enum(["titleCreatorYear", "everything"]).default("titleCreatorYear"),
});
type Summary = Pick<
  ItemData,
  "title" | "creators" | "date" | "itemType" | "DOI" | "url"
> & { item_key: string };
export type SearchResult = {
  items: Summary[];
  total: number;
  next_offset: number | null;
};
export type GetResult = { item_key: string; metadata: ItemData };

/** Read one page. The caller chooses whether to request the next offset. */
export async function search(
  c: Client,
  input: z.input<typeof query>,
): Promise<SearchResult> {
  const { query: q, limit, offset, mode: qmode } = query.parse(input);
  const r = await c.request(
    "/items/top?" +
      new URLSearchParams({
        q,
        qmode,
        limit: String(limit),
        start: String(offset),
        itemType: "-attachment || note || annotation",
      }),
  );
  const { rows, total } = await readPage(r, offset, limit);
  const items = rows.map(
    ({ key, data: { title, creators, date, itemType, DOI, url } }) => ({
      item_key: key,
      title,
      creators,
      date,
      itemType,
      DOI,
      url,
    }),
  );
  return {
    items,
    total,
    next_offset:
      items.length && offset + items.length < total
        ? offset + items.length
        : null,
  };
}
/** Return bibliographic metadata only, preserving additional Zotero fields. */
export async function get(c: Client, k: string): Promise<GetResult> {
  const row = await decode(
    await c.request("/items/" + key.parse(k)),
    item,
    "invalid_item",
  );
  if (row.key !== k) throw new Failure("invalid_item");
  const { data } = row;
  if (["attachment", "note", "annotation"].includes(data.itemType))
    throw new Failure("unsupported_record");
  return { item_key: k, metadata: data };
}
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
