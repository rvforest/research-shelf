import { z } from "zod";
import { Failure, decode } from "../response.ts";
import type { Client } from "../zotero/client.ts";
import { key, readPage, writeReply, type ItemData } from "../zotero/schemas.ts";
import { known, parse } from "../metadata/identifiers.ts";
import { fromCrossref } from "../metadata/crossref.ts";
import { fromArxiv } from "../metadata/arxiv.ts";
import { record, bibliographicData, titleOf } from "../zotero/record.ts";
import { canonicalUrl, compare, type Identity } from "../metadata/identity.ts";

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
const scanLimit = 2000;

function summary(library: Client["library"], k: string, d: ItemData): Summary {
  return {
    item_key: key.parse(k),
    title: titleOf(d),
    link:
      "https://www.zotero.org/" +
      (library.kind === "group" ? "groups/" : "users/") +
      library.id +
      "/items/" +
      k,
    warnings: (["date", "creators", "abstractNote"] as const)
      .filter((f) => !d[f]?.length)
      .map((field) => ({ code: "missing", field })),
  };
}

type ScanResult =
  { found: true; result: AddResult } | { found: false; version: string };

/** Scan under a single library version. Never infer absence from a partial scan. */
async function scan(c: Client, wanted: Identity): Promise<ScanResult> {
  let version = "",
    start = 0;
  let match: AddResult | undefined;
  const seen = new Set<string>();
  let expected: number | undefined;
  for (;;) {
    const limit = Math.min(100, scanLimit - start);
    const page = await c.request(
      "/items/top?limit=" + limit + "&start=" + start,
    );
    const current = page.headers.get("Last-Modified-Version") || "";
    if (!/^\d+$/.test(current) || (version && version !== current))
      throw new Failure("conflict");
    version = current;
    const { rows, total } = await readPage(page, start, limit);
    if (expected !== undefined && total !== expected)
      throw new Failure("invalid_page");
    expected = total;
    for (const row of rows) {
      if (seen.has(row.key)) throw new Failure("invalid_page");
      seen.add(row.key);
      if (compare(wanted, row.data) === "different") continue;
      if (match) throw new Failure("ambiguous_identity");
      const requested = wanted.ids.find(
        (id) => id.kind === "arxiv" && id.revision,
      );
      const revisions = known(row.data).flatMap((id) =>
        id.kind === "arxiv" && id.revision ? [id.revision] : [],
      );
      const details = summary(c.library, row.key, row.data);
      match =
        requested?.kind === "arxiv" &&
        requested.revision &&
        (!revisions.length || revisions.some((v) => v !== requested.revision))
          ? {
              status: "revision_mismatch",
              ...details,
              requested: requested.revision,
              existing: revisions,
            }
          : { status: "already_exists", ...details };
      // Keep the identifier shortcut. Explicit records must resolve to a unique item.
      if (wanted.kind === "identifier") return { found: true, result: match };
    }
    start += rows.length;
    if (start === total) break;
    if (!rows.length || start >= scanLimit)
      throw new Failure("duplicate_check_incomplete");
  }

  return match ? { found: true, result: match } : { found: false, version };
}

/** Create at most once per invocation. Recheck the library after an unknown write outcome. */
export async function add(
  c: Client,
  args: z.input<typeof input>,
  send: typeof fetch,
): Promise<AddResult> {
  const { identifier, record: provided, collection, tags } = input.parse(args);
  const source = provided
    ? { kind: "record" as const, data: bibliographicData(provided) }
    : parse(identifier ?? "");
  const identity: Identity =
    source.kind === "record"
      ? {
          kind: "record",
          itemType: source.data.itemType,
          ids: known(source.data),
          url: source.data.url ? canonicalUrl(source.data.url) : undefined,
        }
      : { kind: "identifier", ids: [source] };
  const check = await scan(c, identity);
  if (check.found) return check.result;
  const { version } = check;
  const data =
    source.kind === "record"
      ? source.data
      : await (source.kind === "doi"
          ? fromCrossref(source, send)
          : fromArxiv(source, send));
  if (!titleOf(data)) throw new Failure("missing_title");
  const body = {
    ...data,
    tags: [...new Set(tags)].map((tag) => ({ tag })),
    collections: collection ? [collection] : [],
  };

  try {
    const response = await c.request("/items", { data: body, version });
    const reply = await decode(response, writeReply, "write_unknown_recheck");
    if (!reply.successful?.["0"]) throw new Failure("item_rejected");
    return {
      status: "created",
      ...summary(c.library, reply.successful["0"].key, data),
    };
  } catch (e) {
    if (e instanceof Failure) throw e;
    throw new Failure("write_unknown_recheck");
  }
}
