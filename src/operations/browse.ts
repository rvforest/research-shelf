import { z } from "zod";
import { Failure } from "../errors.ts";
import type { Library, Page } from "./library.ts";

export const pagination = z.strictObject({
  limit: z.number().int().min(1).max(50).default(10),
  offset: z.number().int().min(0).max(1000000).default(0),
});
export const textQuery = z.string().trim().min(1).max(250).optional();
export const tagQuery = pagination.extend({ query: textQuery });
export type PageInfo = { total: number; next_offset: number | null };

export function pageInfo<T>(
  { rows, total }: Page<T>,
  offset: number,
): PageInfo {
  if (!rows.length && offset < total) throw new Failure("invalid_page");
  const next = offset + rows.length;
  return { total, next_offset: next < total ? next : null };
}
type Collection = {
  collection_key: string;
  name: string;
  parent_key: string | null;
};
export async function listCollections(
  c: Library,
  input: z.input<typeof pagination>,
): Promise<PageInfo & { collections: Collection[] }> {
  const args = pagination.parse(input);
  const page = await c.listCollections(args);
  return {
    collections: page.rows.map(({ key, name, parentKey }) => ({
      collection_key: key,
      name,
      parent_key: parentKey,
    })),
    ...pageInfo(page, args.offset),
  };
}
export async function listTags(
  c: Library,
  input: z.input<typeof tagQuery>,
): Promise<Omit<PageInfo, "total"> & { tags: string[]; total: number | null }> {
  const args = tagQuery.parse(input);
  const { limit, offset } = args;
  const { rows: tags, total } = await c.listTags(args);
  if (!tags.length && offset < total) throw new Failure("invalid_page");

  const next = offset + tags.length;
  if (tags.length === limit && next >= total) {
    // The reported count can be low even when this page fits it exactly.
    return { tags, total: null, next_offset: next };
  }
  if (next > total) {
    // A short nonempty page establishes the end. An empty page beyond the
    // reported total cannot tell us where the last tag was.
    return { tags, total: tags.length ? next : null, next_offset: null };
  }
  return { tags, total, next_offset: next < total ? next : null };
}
