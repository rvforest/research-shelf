import { z } from "zod";
import {
  Failure,
  key,
  readPage,
  decode,
  type ItemData,
  type Client,
} from "./zotero.ts";
import { known, parse, type ID } from "./identifiers.ts";
import { resolve } from "./metadata.ts";
export const input = z.strictObject({
  identifier: z.string(),
  collection: key.optional(),
  tags: z.array(z.string().trim().min(1).max(100)).max(30).default([]),
});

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
const noEntries = z.strictObject({}).optional();
const writeReply = z.union([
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

function summary(library: Client["library"], k: string, d: ItemData): Summary {
  return {
    item_key: key.parse(k),
    title: d.title,
    link: "https://www.zotero.org/users/" + library.id + "/items/" + k,
    warnings: (["date", "creators", "abstractNote"] as const)
      .filter((f) => !d[f]?.length)
      .map((field) => ({ code: "missing", field })),
  };
}

type ScanResult =
  { found: true; result: AddResult } | { found: false; version: string };

/** Scan under a single library version. Never infer absence from a partial scan. */
async function scan(c: Client, id: ID): Promise<ScanResult> {
  let version = "",
    start = 0;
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
      const matches = known(row.data).filter(
        (x) => x.kind === id.kind && x.value === id.value,
      );
      if (!matches.length) continue;
      if (id.kind === "arxiv" && id.revision) {
        const revisions = matches.flatMap((x) =>
          x.kind === "arxiv" && x.revision ? [x.revision] : [],
        );
        if (!revisions.length || revisions.some((v) => v !== id.revision))
          return {
            found: true,
            result: {
              status: "revision_mismatch",
              ...summary(c.library, row.key, row.data),
              requested: id.revision,
              existing: revisions,
            },
          };
      }
      return {
        found: true,
        result: {
          status: "already_exists",
          ...summary(c.library, row.key, row.data),
        },
      };
    }
    start += rows.length;
    if (start === total) break;
    if (!rows.length || start >= scanLimit)
      throw new Failure("duplicate_check_incomplete");
  }

  return { found: false, version };
}

/** Create at most once per invocation. Recheck the library after an unknown write outcome. */
export async function add(
  c: Client,
  args: z.input<typeof input>,
  send: typeof fetch,
): Promise<AddResult> {
  const { identifier, collection, tags } = input.parse(args);
  const id = parse(identifier);
  const check = await scan(c, id);
  if (check.found) return check.result;
  const { version } = check;
  const data = await resolve(id, send);
  if (!data.title) throw new Failure("missing_title");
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
