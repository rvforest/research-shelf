import type { ResolveMetadata } from "../operations/library.ts";
import { fromArxiv } from "./arxiv.ts";
import { fromCrossref } from "./crossref.ts";
export function resolver(send: typeof fetch): ResolveMetadata {
  return (id) =>
    id.kind === "doi" ? fromCrossref(id, send) : fromArxiv(id, send);
}
