import { z } from "zod";
import { decode } from "../response.ts";
import { Failure } from "../errors.ts";

import { bibliographicTypes } from "../bibliography/types.generated.ts";
import type { Page } from "../operations/library.ts";
import { key } from "../bibliography/model.ts";
export const libraryGrant = z.object({
  library: z.literal(true),
  write: z.boolean().optional(),
});
export const keyInfo = z.object({
  userID: z.number().int().positive(),
  access: z.object({
    user: z.unknown().optional(),
    groups: z.unknown().optional(),
  }),
});
const creator = z.object({
  creatorType: z.string(),
  name: z.string().optional(),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
});
const text = z.string().optional();
// Retain type-specific text (including title aliases), dropping server fields.
const fields = Object.fromEntries(
  Object.values(bibliographicTypes).flatMap((type) =>
    type.fields.map((field) => [field, text]),
  ),
);
const data = z.object({
  ...fields,
  itemType: z.string().min(1),
  title: text,
  creators: z.array(creator).optional(),
  date: text,
  DOI: text,
  url: text,
  repository: text,
  archiveID: text,
  extra: text,
  abstractNote: text,
  tags: z.array(z.object({ tag: z.string() })).optional(),
});

export const item = z.object({ key, data });
const name = z.string().regex(/\S/);
export const collection = z.object({
  key,
  data: z.object({ name, parentCollection: z.union([key, z.literal(false)]) }),
});
export const tag = z.object({ tag: name });

/** Require a decimal count. An empty page past the last result is valid. */
export async function decodePage<T>(
  response: Response,
  start: number,
  limit: number,
  schema: z.ZodType<T>,
  { allowUndercount = false } = {},
): Promise<Page<T>> {
  const count = response.headers.get("Total-Results");
  if (!count || !/^\d+$/.test(count) || !Number.isSafeInteger(Number(count)))
    throw new Failure("invalid_page");
  const total = Number(count);
  const rows = await decode(
    response,
    z.array(schema).max(limit),
    "invalid_page",
  );
  if (!allowUndercount && rows.length > Math.max(0, total - start))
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
