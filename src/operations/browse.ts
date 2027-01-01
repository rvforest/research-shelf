import { z } from "zod";
import { Failure } from "../response.ts";
import type { Client } from "../zotero/client.ts";
import { collection, decodePage, tag } from "../zotero/schemas.ts";

export const pagination = z.strictObject({
  limit: z.number().int().min(1).max(50).default(10),
  offset: z.number().int().min(0).max(1000000).default(0),
});
export const textQuery = z.string().trim().min(1).max(250).optional();
export const tagQuery = pagination.extend({ query: textQuery });
export type PageInfo = { total: number; next_offset: number | null };

/** Fetch exactly one page. A premature empty response cannot advance the cursor. */
export async function page<T>(
  c: Client,
  path: string,
  { limit, offset }: z.output<typeof pagination>,
  schema: z.ZodType<T>,
  params = new URLSearchParams(),
): Promise<PageInfo & { rows: T[] }> {
  params.set("limit", String(limit));
  params.set("start", String(offset));
  const { rows, total } = await decodePage(
    await c.request(path + "?" + params),
    offset,
    limit,
    schema,
  );
  if (!rows.length && offset < total) throw new Failure("invalid_page");
  const next = offset + rows.length;
  return { rows, total, next_offset: next < total ? next : null };
}

type Collection = {
  collection_key: string;
  name: string;
  parent_key: string | null;
};
export async function listCollections(
  c: Client,
  input: z.input<typeof pagination>,
): Promise<PageInfo & { collections: Collection[] }> {
  const { rows, ...info } = await page(
    c,
    "/collections",
    pagination.parse(input),
    collection,
  );
  return {
    collections: rows.map(({ key, data }) => ({
      collection_key: key,
      name: data.name,
      parent_key: data.parentCollection || null,
    })),
    ...info,
  };
}

// Zotero wraps q in %...% for LIKE, but PHP considers "0" empty.
// Repeating the trailing wildcard keeps the same substring match.
function tagSubstring(query: string): string {
  return query === "0" ? "0%" : query.replace(/[\\%_]/g, "\\$&");
}

export async function listTags(
  c: Client,
  input: z.input<typeof tagQuery>,
): Promise<Omit<PageInfo, "total"> & { tags: string[]; total: number | null }> {
  const args = tagQuery.parse(input);
  const params = new URLSearchParams(
    args.query ? { q: tagSubstring(args.query), qmode: "contains" } : {},
  );
  const { limit, offset } = args;
  params.set("limit", String(limit));
  params.set("start", String(offset));
  const { rows, total } = await decodePage(
    await c.request("/tags?" + params),
    offset,
    limit,
    tag,
    { allowUndercount: true },
  );
  if (!rows.length && offset < total) throw new Failure("invalid_page");
  const tags = rows.map((row) => row.tag);
  const next = offset + rows.length;
  if (rows.length === limit && next >= total) {
    // The reported count can be low even when this page fits it exactly.
    return { tags, total: null, next_offset: next };
  }
  if (next > total) {
    // A short nonempty page establishes the end. An empty page beyond the
    // reported total cannot tell us where the last tag was.
    return { tags, total: rows.length ? next : null, next_offset: null };
  }
  return { tags, total, next_offset: next < total ? next : null };
}
