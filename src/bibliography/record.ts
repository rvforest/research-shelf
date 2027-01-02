import { z } from "zod";
import { bibliographicTypes } from "./types.generated.ts";
import type { BibliographicRecord } from "./model.ts";
import { known, parse, isArxivRepository } from "./identifiers.ts";
import { canonicalUrl, conflicting } from "./identity.ts";

const text = z
  .string()
  .refine((v) => v.trim().length > 0, "Expected nonempty text");
const creator = z.union([
  z.strictObject({ creatorType: text, name: text }),
  z.strictObject({
    creatorType: text,
    firstName: z.string().optional(),
    lastName: text,
  }),
]);
const types = new Map<
  string,
  { title: string; fields: readonly string[]; roles: readonly string[] }
>(Object.entries(bibliographicTypes));

/** Zotero uses caseName, subject and nameOfAct as type-specific titles. */
export function titleOf(data: BibliographicRecord): string | undefined {
  const values: Record<string, unknown> = data;
  const title = values[types.get(data.itemType)?.title ?? "title"];
  return typeof title === "string" ? title : undefined;
}
function validId(raw: string, kind: "doi" | "arxiv"): boolean {
  try {
    return parse(raw).kind === kind;
  } catch {
    return false;
  }
}

// Show the union of available bibliographic fields in tools/list. Validate the
// narrower per-type set and creator roles before any library request.
const fields = Object.fromEntries(
  [...types.values()].flatMap((type) =>
    type.fields.map((field) => [field, text.optional()]),
  ),
);
export const record = z
  .strictObject({
    ...fields,
    itemType: z.enum(Object.keys(bibliographicTypes)),
    title: text.optional(),
    DOI: text.optional(),
    url: text.optional(),
    archiveID: text.optional(),
    extra: text.optional(),
    creators: z.array(creator).optional(),
  })
  .describe(
    "Zotero bibliographic fields for the chosen type. Supply a title and DOI, arXiv ID or HTTP(S) URL. No tags, collections or server fields.",
  )
  .superRefine((data, ctx) => {
    const type = types.get(data.itemType);
    if (!type) return;
    function issue(field: string, message: string) {
      ctx.addIssue({ code: "custom", path: [field], message });
    }
    const values: Record<string, unknown> = data;
    if (!text.safeParse(values[type.title]).success)
      issue(type.title, "A nonempty " + type.title + " is required");
    for (const name of Object.keys(data)) {
      if (name === "itemType" || name === "creators") continue;
      if (!type.fields.includes(name))
        issue(name, "Field is not allowed for " + data.itemType);
    }
    data.creators?.forEach((c, index) => {
      if (!type.roles.includes(c.creatorType))
        ctx.addIssue({
          code: "custom",
          path: ["creators", index, "creatorType"],
          message:
            "Allowed roles for " +
            data.itemType +
            " are " +
            type.roles.join(", "),
        });
    });
    if (data.url && !canonicalUrl(data.url))
      issue("url", "Expected an absolute HTTP(S) URL without credentials");
    if (data.DOI && !validId(data.DOI, "doi")) issue("DOI", "Invalid DOI");
    if (
      data.archiveID &&
      isArxivRepository(values.repository) &&
      !validId(data.archiveID, "arxiv")
    )
      issue("archiveID", "Invalid arXiv identifier");
    for (const line of data.extra?.split("\n") ?? []) {
      if (
        /^(doi|arxiv):/i.test(line) &&
        !validId(line, /^doi:/i.test(line) ? "doi" : "arxiv")
      )
        issue("extra", "Invalid DOI or arXiv line");
    }
    const ids = known(data);
    if (!ids.length && !data.url)
      issue(
        "url",
        "Supply a DOI, arXiv identifier or HTTP(S) URL. ISBN alone is not an identity.",
      );
    const revisions = ids.flatMap((id) =>
      id.kind === "arxiv" && id.revision ? [id.revision] : [],
    );
    if (conflicting(ids) || new Set(revisions).size > 1)
      issue("itemType", "Conflicting identifiers or revisions");
  });

/** Copy only schema-listed fields, discarding upstream control fields. */
export function bibliographicData(
  value: BibliographicRecord,
): BibliographicRecord {
  const { itemType, creators } = value;
  const data: BibliographicRecord = { itemType };
  const output: Record<string, unknown> = data;
  const values: Record<string, unknown> = value;
  if (creators) data.creators = creators;
  for (const name of types.get(itemType)?.fields ?? []) {
    const field = values[name];
    if (typeof field === "string") output[name] = field;
  }
  return data;
}
