import { z } from "zod";
import type { Client } from "../zotero/client.ts";
import { readPage, type ItemData } from "../zotero/schemas.ts";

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
