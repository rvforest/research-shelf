import { XMLParser, XMLValidator } from "fast-xml-parser";
import { z } from "zod";
import { Failure } from "../errors.ts";
import type { BibliographicRecord } from "../bibliography/model.ts";
import { parse, type ID } from "../bibliography/identifiers.ts";
import { clean, fetchMetadata } from "./provider.ts";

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
function entry(xml: string): z.infer<typeof atom>["feed"]["entry"] {
  if (XMLValidator.validate(xml) !== true) throw new Failure("invalid_xml");
  const raw: unknown = new XMLParser({ parseTagValue: false }).parse(xml);
  const result = atom.safeParse(raw);
  if (!result.success) throw new Failure("invalid_metadata");
  return result.data.feed.entry;
}

/** Require the returned arXiv manuscript and revision to match the request. */
export async function fromArxiv(
  id: Extract<ID, { kind: "arxiv" }>,
  send: typeof fetch,
): Promise<BibliographicRecord> {
  const encoded = encodeURIComponent(id.value + (id.revision || ""));
  const r = await fetchMetadata(
    "https://export.arxiv.org/api/query?id_list=" + encoded + "&max_results=1",
    send,
  );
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
