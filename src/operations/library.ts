import type {
  StoredItem,
  NewItem,
  BibliographicRecord,
} from "../bibliography/model.ts";
import type { ID } from "../bibliography/identifiers.ts";

export type ResolveMetadata = (id: ID) => Promise<BibliographicRecord>;
export type Pagination = { limit: number; offset: number };
export type Page<T> = { rows: T[]; total: number };
export type Collection = {
  key: string;
  name: string;
  parentKey: string | null;
};
export type SearchQuery = Pagination & {
  query?: string;
  mode: "titleCreatorYear" | "everything";
  tags?: string[];
  collection?: string;
};

export type ItemTag = {
  tag: string;
  type?: 0 | 1;
  [property: string]: unknown;
};
export type OrganizationSnapshot = {
  version: number;
  collections: string[];
  tags: ItemTag[];
};
export type OrganizationPatch = Partial<
  Pick<OrganizationSnapshot, "collections" | "tags">
>;

export interface Library {
  readonly canAdd: boolean;
  itemLink(key: string): string;
  getItem(key: string): Promise<StoredItem>;
  searchItems(query: SearchQuery): Promise<Page<StoredItem>>;
  listCollections(query: Pagination): Promise<Page<Collection>>;
  listTags(query: Pagination & { query?: string }): Promise<Page<string>>;
  /** Read the version and complete membership arrays for an editable item. */
  readOrganization(key: string): Promise<OrganizationSnapshot>;
  checkCollection(key: string): Promise<void>;
  /** Atomically patch only the supplied membership fields at the given item version. */
  patchOrganization(
    key: string,
    patch: OrganizationPatch,
    version: number,
  ): Promise<void>;
  /** All top-level items, including those excluded from ordinary search. */
  scanItems(query: Pagination): Promise<Page<StoredItem> & { version: string }>;
  /** Create once, conditional on the version observed during the scan. */
  createItem(item: NewItem, version: string): Promise<string>;
}
