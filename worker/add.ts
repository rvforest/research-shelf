import { XMLParser } from "fast-xml-parser";
import { z } from "zod";
import { Failure, key, type Client } from "./read.ts";
type ID =
  | { kind: "doi"; value: string }
  | { kind: "arxiv"; value: string; revision?: string };
export function parse(raw: string): ID {
  let s = raw.trim().toLowerCase();
  if (s.length > 300) throw new Failure("invalid_id");
  if (/^https:\/\/(dx\.)?doi\.org\//.test(s))
    s = decodeURIComponent(s.split("/").slice(3).join("/").split(/[?#]/)[0]);
  s = s.replace(/^doi:\s*/, "");
  if (/^10\.\d{4,9}\/[^\s\x00-\x1f]+$/.test(s))
    return { kind: "doi", value: s };
  const m = s
    .replace(/^https:\/\/(www\.)?arxiv\.org\/(abs|pdf)\/|^arxiv:\s*/, "")
    .match(/^((?:\d{4}\.\d{4,5}|[a-z.-]+\/\d{7}))(v[1-9]\d*)?(?:\.pdf)?$/);
  if (!m) throw new Failure("invalid_id");
  return { kind: "arxiv", value: m[1], revision: m[2] };
}
function known(data: any) {
  return [
    data.DOI,
    data.archiveID,
    data.url,
    ...String(data.extra || "")
      .split("\n")
      .filter((x) => /^(doi|arxiv):/i.test(x)),
  ].flatMap((v) => {
    try {
      return [parse(v.replace(/^http:/, "https:"))];
    } catch {
      return [];
    }
  });
}
const clean = (v: unknown) =>
  typeof v === "string"
    ? v
        .replace(/<[^>]*>/g, "")
        .replace(/\s+/g, " ")
        .trim()
    : "";
async function resolve(id: ID, send: typeof fetch) {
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
  if (id.kind === "arxiv") {
    const xml = await r.text();
    if (xml.length > 1000000 || /<!DOCTYPE|<!ENTITY/i.test(xml))
      throw new Failure("invalid_xml");
    const a = new XMLParser({ parseTagValue: false }).parse(xml).feed?.entry;
    const actual = parse(a?.id?.replace(/^http:/, "https:") || "");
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
      creators: [a.author]
        .flat()
        .filter((x) => clean(x?.name))
        .map((x) => ({ creatorType: "author", name: clean(x.name) })),
    };
  }
  const m = (await r.json()).message;
  if (m?.DOI?.toLowerCase() !== id.value)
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
    date: m.issued?.["date-parts"]?.[0]?.join("-") || "",
    abstractNote: clean(m.abstract),
    creators: (m.author || [])
      .filter((x: any) => x.family || x.name)
      .map((x: any) => ({
        creatorType: "author",
        ...(x.family
          ? { lastName: x.family, firstName: x.given || "" }
          : { name: x.name }),
      })),
  };
}
export const input = z.strictObject({
  identifier: z.string(),
  collection: key.optional(),
  tags: z.array(z.string().trim().min(1).max(100)).max(30).default([]),
});
export async function add(
  c: Client,
  args: z.input<typeof input>,
  send: typeof fetch,
) {
  const { identifier, collection, tags } = input.parse(args);
  const id = parse(identifier);
  function result(status: string, k: string, d: any) {
    return {
      status,
      item_key: key.parse(k),
      title: d.title,
      link: "https://www.zotero.org/users/" + c.library.id + "/items/" + k,
      warnings: ["date", "creators", "abstractNote"]
        .filter((f) => !d[f]?.length)
        .map((field) => ({ code: "missing", field })),
    };
  }
  // Scan bounded metadata pages under a single library version. Never infer absence from truncated search.
  let version = "",
    start = 0;
  for (;;) {
    const page = await c.request("/items/top?limit=100&start=" + start);
    const current = page.headers.get("Last-Modified-Version") || "";
    if (!/^\d+$/.test(current) || (version && version !== current))
      throw new Failure("conflict");
    version = current;
    const rows = await page.json();
    const total = Number(page.headers.get("Total-Results") ?? NaN);
    if (
      !Number.isSafeInteger(total) ||
      !Array.isArray(rows) ||
      total < start + rows.length
    )
      throw new Failure("invalid_page");
    for (const row of rows) {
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
            ...result("revision_mismatch", row.key, row.data),
            requested: id.revision,
            existing: revisions,
          };
      }
      return result("already_exists", row.key, row.data);
    }
    start += rows.length;
    if (start === total) break;
    if (!rows.length || start >= 2000)
      throw new Failure("duplicate_check_incomplete");
  }
  const data = await resolve(id, send);
  if (!data.title) throw new Failure("missing_title");
  const body = {
    ...data,
    tags: [...new Set(tags)].map((tag) => ({ tag })),
    collections: collection ? [collection] : [],
  };
  let reply;
  try {
    reply = await (await c.request("/items", { data: body, version })).json();
  } catch (e) {
    if (e instanceof Failure) throw e;
    throw new Failure("write_unknown_recheck");
  }
  if (reply.failed?.["0"]) throw new Failure("item_rejected");
  const k = reply.successful?.["0"]?.key;
  if (!key.safeParse(k).success) throw new Failure("write_unknown_recheck");
  return result("created", k, data);
}
