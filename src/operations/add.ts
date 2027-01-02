import { z } from "zod";

import { Failure } from "../errors.ts";
import type { Library, ResolveMetadata } from "./library.ts";
import { key, type BibliographicRecord } from "../bibliography/model.ts";
import { parse } from "../bibliography/identifiers.ts";
import { record, bibliographicData, titleOf } from "../bibliography/record.ts";
import { recordIdentity, type Identity } from "../bibliography/identity.ts";
import { scan } from "./duplicates.ts";
export const input = z
  .strictObject({
    identifier: z
      .string()
      .describe(
        "DOI or arXiv identifier or HTTPS link. Omit when supplying record.",
      )
      .optional(),
    record: record.optional(),
    collection: key.optional(),
    tags: z.array(z.string().trim().min(1).max(100)).max(30).default([]),
  })
  .refine(
    (v) => (v.identifier === undefined) !== (v.record === undefined),
    "Supply exactly one of identifier or record",
  );

type Summary = {
  item_key: string;
  title?: string;
  link: string;
  warnings: { code: "missing"; field: string }[];
};
export type AddResult = Summary &
  (
    | { status: "created" | "already_exists" }
    | { status: "revision_mismatch"; requested: string; existing: string[] }
  );
function summary(library: Library, k: string, d: BibliographicRecord): Summary {
  return {
    item_key: key.parse(k),
    title: titleOf(d),
    link: library.itemLink(k),
    warnings: (["date", "creators", "abstractNote"] as const)
      .filter((f) => !d[f]?.length)
      .map((field) => ({ code: "missing", field })),
  };
}

/** Create at most once per invocation. Recheck the library after an unknown write outcome. */
export async function add(
  c: Library,
  args: z.input<typeof input>,
  resolve: ResolveMetadata,
): Promise<AddResult> {
  if (!c.canAdd) throw new Failure("write_scope_required");
  const { identifier, record: provided, collection, tags } = input.parse(args);
  const source = provided
    ? { kind: "record" as const, data: bibliographicData(provided) }
    : parse(identifier ?? "");
  const identity: Identity =
    source.kind === "record"
      ? recordIdentity(source.data)
      : { kind: "identifier", ids: [source] };
  const check = await scan(c, identity);
  if (check.found) {
    const { row, match } = check.result;
    const details = summary(c, row.key, row.data);
    return match.kind === "same"
      ? { status: "already_exists", ...details }
      : {
          status: "revision_mismatch",
          requested: match.requested,
          existing: match.existing,
          ...details,
        };
  }
  const data = source.kind === "record" ? source.data : await resolve(source);
  if (!titleOf(data)) throw new Failure("missing_title");
  const created = await c.createItem(
    { record: data, tags: [...new Set(tags)], collection },
    check.version,
  );
  return { status: "created", ...summary(c, created, data) };
}
