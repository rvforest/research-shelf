import { z } from "zod";
import { key } from "../bibliography/model.ts";
import { Failure } from "../errors.ts";
import type {
  Library,
  OrganizationPatch,
  OrganizationSnapshot,
} from "./library.ts";

const collectionKeys = z.array(key).max(20).default([]);
const tagNames = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .refine(
        (value) => Array.from(value).length <= 255,
        "Tag names cannot exceed 255 characters",
      )
      .refine(
        (value) => !/[\u0000-\u001f\u007f]/.test(value),
        "Tag names cannot contain control characters",
      ),
  )
  .max(30)
  .default([]);

export const organizeInput = z
  .strictObject({
    item_key: key,
    add_collections: collectionKeys,
    remove_collections: collectionKeys,
    add_tags: tagNames,
    remove_tags: tagNames,
  })
  .refine(
    ({ add_collections, remove_collections, add_tags, remove_tags }) =>
      add_collections.length +
        remove_collections.length +
        add_tags.length +
        remove_tags.length >
      0,
    "Request at least one collection or tag change",
  )
  .refine(
    ({ add_collections, remove_collections, add_tags, remove_tags }) =>
      !add_collections.some((k) => remove_collections.includes(k)) &&
      !add_tags.some((t) => remove_tags.includes(t)),
    "An identity cannot be added and removed in the same request",
  );

export type OrganizeResult = {
  status: "updated" | "unchanged";
  item_key: string;
  collections: string[];
  tags: string[];
};

function summary(
  status: OrganizeResult["status"],
  itemKey: string,
  snapshot: OrganizationSnapshot,
): OrganizeResult {
  return {
    status,
    item_key: itemKey,
    collections: snapshot.collections,
    tags: [...new Set(snapshot.tags.map(({ tag }) => tag))],
  };
}

/** Apply a delta to one version of an existing item with at most one write. */
export async function organize(
  library: Library,
  args: z.input<typeof organizeInput>,
): Promise<OrganizeResult> {
  const {
    item_key: itemKey,
    add_collections,
    remove_collections,
    add_tags,
    remove_tags,
  } = organizeInput.parse(args);
  if (!library.canAdd) throw new Failure("write_scope_required");
  const current = await library.readOrganization(itemKey);
  const removedCollections = new Set(remove_collections);
  const removedTags = new Set(remove_tags);
  const existingCollections = new Set(current.collections);
  const existingTags = new Set(current.tags.map(({ tag }) => tag));
  const newCollections = [...new Set(add_collections)].filter(
    (k) => !existingCollections.has(k),
  );
  const newTags = [...new Set(add_tags)].filter((t) => !existingTags.has(t));
  const collections = current.collections.filter(
    (k) => !removedCollections.has(k),
  );
  const tags = current.tags.filter(({ tag }) => !removedTags.has(tag));
  const patch: OrganizationPatch = {};
  if (
    newCollections.length ||
    collections.length !== current.collections.length
  )
    patch.collections = [...collections, ...newCollections];
  if (newTags.length || tags.length !== current.tags.length)
    patch.tags = [...tags, ...newTags.map((tag) => ({ tag }))];
  if (!patch.collections && !patch.tags)
    return summary("unchanged", itemKey, current);
  for (const k of newCollections) await library.checkCollection(k);
  await library.patchOrganization(itemKey, patch, current.version);
  try {
    return summary("updated", itemKey, await library.readOrganization(itemKey));
  } catch (error) {
    throw new Failure(
      "organization_readback_failed",
      error instanceof Failure ? error.retry : undefined,
    );
  }
}
