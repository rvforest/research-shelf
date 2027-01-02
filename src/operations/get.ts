import { Failure } from "../errors.ts";
import type { Library } from "./library.ts";
import {
  key,
  isBibliographic,
  type StoredItem,
} from "../bibliography/model.ts";
import { bibliographicData } from "../bibliography/record.ts";

export type GetResult = { item_key: string; metadata: StoredItem["data"] };

/** Return bibliographic metadata only, including tags. */
export async function get(c: Library, k: string): Promise<GetResult> {
  const { data } = await c.getItem(key.parse(k));
  if (!isBibliographic(data.itemType)) throw new Failure("unsupported_record");
  return {
    item_key: k,
    metadata: {
      ...bibliographicData(data),
      ...(data.tags ? { tags: data.tags } : {}),
    },
  };
}
