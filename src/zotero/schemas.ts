import { z } from "zod";
import { Failure, decode } from "../response.ts";

export const key = z.string().regex(/^[A-Z0-9]{8}$/);
export const keyInfo = z.object({
  userID: z.number().int().positive(),
  access: z.object({
    user: z.object({
      library: z.literal(true),
      write: z.boolean().optional(),
    }),
  }),
});
const creator = z.looseObject({
  creatorType: z.string(),
  name: z.string().optional(),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
});
const text = z.string().optional();
const data = z.looseObject({
  itemType: z.string().min(1),
  title: text,
  creators: z.array(creator).optional(),
  date: text,
  DOI: text,
  url: text,
  archiveID: text,
  extra: text,
  abstractNote: text,
  tags: z.array(z.looseObject({ tag: z.string() })).optional(),
});
export type ItemData = z.infer<typeof data>;
export const item = z.object({ key, data });
type Page = { rows: z.infer<typeof item>[]; total: number };

/** Require a decimal count. An empty page past the last result is valid. */
export async function readPage(
  response: Response,
  start: number,
  limit: number,
): Promise<Page> {
  const count = response.headers.get("Total-Results");
  if (!count || !/^\d+$/.test(count) || !Number.isSafeInteger(Number(count)))
    throw new Failure("invalid_page");
  const total = Number(count);
  const rows = await decode(response, z.array(item).max(limit), "invalid_page");
  if (rows.length > Math.max(0, total - start))
    throw new Failure("invalid_page");
  return { rows, total };
}

const noEntries = z.strictObject({}).optional();
export const writeReply = z.union([
  z.object({
    successful: z.strictObject({ "0": z.object({ key }) }),
    failed: noEntries,
    unchanged: noEntries,
  }),
  z.object({
    failed: z.strictObject({ "0": z.object({ code: z.number() }) }),
    successful: noEntries,
    unchanged: noEntries,
  }),
]);
