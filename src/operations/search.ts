import { z } from "zod";
import type { Client } from "../zotero/client.ts";
import { item, key, type ItemData } from "../zotero/schemas.ts";
import { page, pagination, textQuery, type PageInfo } from "./browse.ts";

const literalTag = z
  .string()
  .min(1)
  .max(100)
  .refine(
    (t) => t === t.trim() && !/[\u0000-\u001f\u007f]/.test(t),
    "Use a tag without surrounding whitespace or control characters",
  )
  .refine(
    (t) => !t.includes("||") && !t.startsWith("\\-"),
    "Whole-name tag filters cannot contain || or start with a backslash followed by a hyphen",
  );

export const query = pagination.extend({
  query: textQuery,
  mode: z.enum(["titleCreatorYear", "everything"]).default("titleCreatorYear"),
  collection: key.optional(),
  tags: z.array(literalTag).min(1).max(30).optional(),
});
type Summary = Pick<
  ItemData,
  "title" | "creators" | "date" | "itemType" | "DOI" | "url"
> & { item_key: string };
export type SearchResult = PageInfo & { items: Summary[] };

/** Combine text, direct collection membership and all literal tags on one page. */
export async function search(
  c: Client,
  input: z.input<typeof query>,
): Promise<SearchResult> {
  const args = query.parse(input);
  const { collection, tags, query: q, mode: qmode } = args;
  const path = collection
    ? "/collections/" + collection + "/items/top"
    : "/items/top";
  const params = new URLSearchParams(q ? { q, qmode } : {});
  params.set("itemType", "-attachment || note || annotation");
  // Repeated tag parameters mean AND. A leading hyphen otherwise means NOT.
  for (const tag of tags ?? [])
    params.append("tag", tag.startsWith("-") ? "\\" + tag : tag);
  const { rows, ...info } = await page(c, path, args, item, params);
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
  return { items, ...info };
}
