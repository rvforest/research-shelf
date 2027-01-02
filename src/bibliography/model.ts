import { z } from "zod";
import type { bibliographicTypes } from "./types.generated.ts";
export const key = z.string().regex(/^[A-Z0-9]{8}$/);
type Field =
  (typeof bibliographicTypes)[keyof typeof bibliographicTypes]["fields"][number];
export type BibliographicRecord = Partial<Record<Field, string>> & {
  itemType: string;
  creators?: {
    creatorType: string;
    name?: string;
    firstName?: string;
    lastName?: string;
  }[];
};
export type StoredItem = {
  key: string;
  data: BibliographicRecord & { tags?: { tag: string }[] };
};
export type NewItem = {
  record: BibliographicRecord;
  tags: string[];
  collection?: string;
};
export function isBibliographic(itemType: string): boolean {
  return !["attachment", "annotation", "note"].includes(itemType);
}
