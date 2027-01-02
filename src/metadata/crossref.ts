import { z } from "zod";
import { decode } from "../response.ts";
import { Failure } from "../errors.ts";
import type { BibliographicRecord } from "../bibliography/model.ts";
import type { ID } from "../bibliography/identifiers.ts";
import { clean, fetchMetadata } from "./provider.ts";

const optionalText = z.string().optional();
const crossref = z.object({
  message: z.object({
    DOI: z.string(),
    type: z.string(),
    subtype: optionalText,
    title: z.array(z.string()).optional(),
    "container-title": z.array(z.string()).optional(),
    volume: optionalText,
    issue: optionalText,
    page: optionalText,
    abstract: optionalText,
    issued: z
      .object({ "date-parts": z.array(z.array(z.number().int().nullable())) })
      .optional(),
    author: z
      .array(
        z.object({
          family: optionalText,
          given: optionalText,
          name: optionalText,
        }),
      )
      .optional(),
  }),
});

/** Resolve a DOI and map supported Crossref works to Zotero metadata. */
export async function fromCrossref(
  id: Extract<ID, { kind: "doi" }>,
  send: typeof fetch,
): Promise<BibliographicRecord> {
  const r = await fetchMetadata(
    "https://api.crossref.org/works/" + encodeURIComponent(id.value),
    send,
  );
  const { message: m } = await decode(r, crossref, "invalid_metadata");
  if (m.DOI.toLowerCase() !== id.value)
    throw new Failure("identifier_mismatch");
  const container = clean(m["container-title"]?.[0]);
  const fields =
    m.type === "journal-article"
      ? {
          itemType: "journalArticle",
          publicationTitle: container,
          volume: m.volume,
          issue: m.issue,
          pages: m.page,
        }
      : m.type === "proceedings-article"
        ? {
            itemType: "conferencePaper",
            proceedingsTitle: container,
            pages: m.page,
          }
        : m.type === "posted-content" && m.subtype === "preprint"
          ? { itemType: "preprint", repository: container }
          : null;
  if (!fields) throw new Failure("unsupported_type");
  return {
    ...fields,
    title: clean(m.title?.[0]),
    DOI: id.value,
    url: "https://doi.org/" + id.value,
    date:
      m.issued?.["date-parts"]?.[0]?.filter((v) => v !== null).join("-") || "",
    abstractNote: clean(m.abstract),
    creators: (m.author || [])
      .filter((x) => x.family || x.name)
      .map((x) => ({
        creatorType: "author",
        ...(x.family
          ? { lastName: x.family, firstName: x.given || "" }
          : { name: x.name }),
      })),
  };
}
