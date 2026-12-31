import { XMLParser, XMLValidator } from "fast-xml-parser";
import { z } from "zod";
import { Failure, decode, type ItemData } from "./zotero.ts";
import { parse, type ID } from "./identifiers.ts";

const author = z.object({ name: z.string() });
const atom = z.object({
  feed: z.object({
    entry: z.object({
      id: z.string(),
      title: z.string().optional(),
      published: z.string().optional(),
      summary: z.string().optional(),
      author: z.union([author, z.array(author)]).optional(),
    }),
  }),
});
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

function entry(xml: string): z.infer<typeof atom>["feed"]["entry"] {
  if (XMLValidator.validate(xml) !== true) throw new Failure("invalid_xml");
  const raw: unknown = new XMLParser({ parseTagValue: false }).parse(xml);
  const result = atom.safeParse(raw);
  if (!result.success) throw new Failure("invalid_metadata");
  return result.data.feed.entry;
}
const clean = (v: unknown) =>
  typeof v === "string"
    ? v
        .replace(/<[^>]*>/g, "")
        .replace(/\s+/g, " ")
        .trim()
    : "";
/** Resolve one identifier on a fixed origin without sending Zotero credentials. */
export async function resolve(id: ID, send: typeof fetch): Promise<ItemData> {
  const options = {
    redirect: "error" as const,
    signal: AbortSignal.timeout(10000),
  };
  const encoded = encodeURIComponent(
    id.value + (id.kind === "arxiv" ? id.revision || "" : ""),
  );
  const r = await send(
    id.kind === "doi"
      ? "https://api.crossref.org/works/" + encoded
      : "https://export.arxiv.org/api/query?id_list=" +
          encoded +
          "&max_results=1",
    options,
  );
  if (!r.ok)
    throw new Failure(
      "metadata_" + r.status,
      Number(r.headers.get("retry-after")) || undefined,
    );
  return id.kind === "arxiv" ? fromArxiv(id, r) : fromCrossref(id, r);
}

async function fromArxiv(
  id: Extract<ID, { kind: "arxiv" }>,
  r: Response,
): Promise<ItemData> {
  const xml = await r.text();
  if (xml.length > 1000000 || /<!DOCTYPE|<!ENTITY/i.test(xml))
    throw new Failure("invalid_xml");
  const a = entry(xml);
  const actual = parse(a.id.replace(/^http:/, "https:"));
  if (
    actual.kind !== "arxiv" ||
    actual.value !== id.value ||
    !actual.revision ||
    (id.revision && actual.revision !== id.revision)
  )
    throw new Failure("revision_mismatch");
  const archiveID = actual.value + actual.revision;
  return {
    itemType: "preprint",
    title: clean(a.title),
    repository: "arXiv",
    archiveID,
    url: "https://arxiv.org/abs/" + archiveID,
    date: clean(a.published).slice(0, 10),
    abstractNote: clean(a.summary),
    creators: [a.author ?? []]
      .flat()
      .filter((x) => clean(x?.name))
      .map((x) => ({ creatorType: "author", name: clean(x.name) })),
  };
}

async function fromCrossref(
  id: Extract<ID, { kind: "doi" }>,
  r: Response,
): Promise<ItemData> {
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
