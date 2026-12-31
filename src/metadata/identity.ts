import { known, type ID } from "./identifiers.ts";
import type { ItemData } from "../zotero/schemas.ts";
import { Failure } from "../response.ts";

/** Comparison only. Preserve reserved escapes, fragments, query order and path case. */
export function canonicalUrl(value: string): string | undefined {
  if (
    !/^https?:\/\/[^/?#]+/i.test(value) ||
    /[\s\\\u0000-\u001f\u007f]|%(?![0-9a-f]{2})/i.test(value)
  )
    return;
  try {
    const url = new URL(value);
    if (url.username || url.password || value.split("/")[2].includes("@"))
      return;
    return url.href.replace(/%[a-f0-9]{2}/gi, (escape) => {
      const ch = String.fromCharCode(parseInt(escape.slice(1), 16));
      return /[A-Za-z0-9._~-]/.test(ch) ? ch : escape.toUpperCase();
    });
  } catch {
    return;
  }
}

export type Identity =
  | { kind: "identifier"; ids: [ID] }
  | { kind: "record"; ids: ID[]; url?: string; itemType: string };

/** Detect inconsistent strong identifiers in either a supplied or stored record. */
export function conflicting(ids: ID[]): boolean {
  const seen = new Map<string, string>();
  for (const id of ids) {
    if (seen.has(id.kind) && seen.get(id.kind) !== id.value) return true;
    seen.set(id.kind, id.value);
  }
  return false;
}

type Match = "different" | "same";
/** A shared web address cannot override a disagreement between strong IDs. */
export function compare(wanted: Identity, data: ItemData): Match {
  if (["attachment", "note", "annotation"].includes(data.itemType))
    return "different";
  const saved = known(data);
  const shared = wanted.ids.some((a) =>
    saved.some((b) => a.kind === b.kind && a.value === b.value),
  );
  const sameUrl =
    wanted.kind === "record" &&
    wanted.url !== undefined &&
    data.url &&
    wanted.url === canonicalUrl(data.url);
  if (!shared && !sameUrl) return "different";
  if (wanted.kind === "identifier") return "same";
  if (
    (wanted.itemType === "preprint" && data.itemType === "journalArticle") ||
    (wanted.itemType === "journalArticle" && data.itemType === "preprint") ||
    conflicting([...wanted.ids, ...saved]) ||
    (!shared && wanted.ids.length && saved.length)
  )
    throw new Failure("identifier_conflict");
  return "same";
}
