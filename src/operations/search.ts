import { z } from "zod";
import type { Library } from "./library.ts";
import { titleOf } from "../bibliography/record.ts";
import { key, type BibliographicRecord } from "../bibliography/model.ts";
import { pageInfo, pagination, textQuery, type PageInfo } from "./browse.ts";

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
  BibliographicRecord,
  "title" | "creators" | "date" | "itemType" | "DOI" | "url"
> & { item_key: string };
export type SearchResult = PageInfo & { items: Summary[] };

/** Combine text, direct collection membership and all literal tags on one page. */
export async function search(
  c: Library,
  input: z.input<typeof query>,
): Promise<SearchResult> {
  const args = query.parse(input);
  const page = await c.searchItems(args);
  const items = page.rows.map(({ key, data }) => {
    const { creators, date, itemType, DOI, url } = data;
    return {
      item_key: key,
      title: titleOf(data),
      creators,
      date,
      itemType,
      DOI,
      url,
    };
  });
  return { items, ...pageInfo(page, args.offset) };
}
