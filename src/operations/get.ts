import { Failure, decode } from "../response.ts";
import type { Client } from "../zotero/client.ts";
import { key, item, type ItemData } from "../zotero/schemas.ts";

export type GetResult = { item_key: string; metadata: ItemData };

/** Return bibliographic metadata only, preserving additional Zotero fields. */
export async function get(c: Client, k: string): Promise<GetResult> {
  const row = await decode(
    await c.request("/items/" + key.parse(k)),
    item,
    "invalid_item",
  );
  if (row.key !== k) throw new Failure("invalid_item");
  const { data } = row;
  if (["attachment", "note", "annotation"].includes(data.itemType))
    throw new Failure("unsupported_record");
  return { item_key: k, metadata: data };
}
