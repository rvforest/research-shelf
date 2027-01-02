import { Failure } from "../errors.ts";
import type { BibliographicRecord } from "./model.ts";

export type ID =
  | { kind: "doi"; value: string }
  | { kind: "arxiv"; value: string; revision?: string };
/** Normalize a DOI or arXiv identifier without fetching the supplied URL. */
export function parse(raw: string): ID {
  let s = raw.trim().toLowerCase();
  if (s.length > 300) throw new Failure("invalid_id");
  if (/^https:\/\/(dx\.)?doi\.org\//.test(s)) {
    try {
      s = decodeURIComponent(
        s.split("/").slice(3).join("/").split(/[?#]/)[0],
      ).toLowerCase();
    } catch {
      throw new Failure("invalid_id");
    }
  }
  s = s.replace(/^doi:\s*/, "");
  if (/^10\.\d{4,9}\/[^\s\x00-\x1f]+$/.test(s))
    return { kind: "doi", value: s };
  const m = s
    .replace(/^https:\/\/(www\.)?arxiv\.org\/(abs|pdf)\/|^arxiv:\s*/, "")
    .match(/^((?:\d{4}\.\d{4,5}|[a-z.-]+\/\d{7}))(v[1-9]\d*)?(?:\.pdf)?$/);
  if (!m) throw new Failure("invalid_id");
  return { kind: "arxiv", value: m[1], revision: m[2] };
}
/** Extract recognized identifiers without requiring them on every item. */
export function known(data: BibliographicRecord): ID[] {
  return [
    data.DOI,
    // An archive number from another repository is not an arXiv identity.
    !data.repository || isArxivRepository(data.repository)
      ? data.archiveID
      : undefined,
    data.url?.replace(
      /^(https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf)\/[^?#]+)[?#].*$/i,
      "$1",
    ),
    ...String(data.extra || "")
      .split("\n")
      .filter((x) => /^(doi|arxiv):/i.test(x)),
  ].flatMap((v) => {
    if (!v) return [];
    try {
      return [parse(v.replace(/^http:/, "https:"))];
    } catch {
      return [];
    }
  });
}

/** Repository-qualified archive numbers only identify arXiv in its own namespace. */
export function isArxivRepository(value: unknown): boolean {
  return typeof value === "string" && /^arxiv(?:\.org)?$/i.test(value.trim());
}
