import { decode } from "../response.ts";
import { Failure, type ErrorCode } from "../errors.ts";
import {
  libraryGrant,
  keyInfo,
  decodePage,
  writeReply,
  item,
  tag,
  collection,
  organizationItem,
  organizationPatch,
  itemVersion,
} from "./schemas.ts";
import { isBibliographic, key } from "../bibliography/model.ts";
import type { Library, Pagination } from "../operations/library.ts";
import { z } from "zod";

function libraryError(status: number): ErrorCode {
  switch (status) {
    case 412:
      return "library_changed";
    case 429:
      return "rate_limited";
    case 404:
      return "not_found";
    case 401:
    case 403:
      return "permission_denied";
    default:
      return "library_failure";
  }
}
type WriteRequest =
  | { method: "POST"; data: [object]; version: string }
  | { method: "PATCH"; data: object; version: string };
const groupGrants = z.record(z.string(), z.unknown());
/** Resolve one library from deployment configuration and scoped key grants. */
export async function client(
  token: string,
  send = fetch,
  groupID?: string,
): Promise<Library> {
  if (
    groupID !== undefined &&
    (!/^[1-9][0-9]*$/.test(groupID) || !Number.isSafeInteger(Number(groupID)))
  )
    throw new Failure("invalid_group_id");
  let until = 0;
  async function call(path: string, write?: WriteRequest) {
    if (Date.now() < until)
      throw new Failure("rate_limited", Math.ceil((until - Date.now()) / 1000));
    const r = await send("https://api.zotero.org" + path, {
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      method: write?.method ?? "GET",
      headers: {
        "Zotero-API-Key": token,
        "Zotero-API-Version": "3",
        ...(write
          ? {
              "Content-Type": "application/json",
              "If-Unmodified-Since-Version": write.version,
            }
          : {}),
      },
      body: write ? JSON.stringify(write.data) : undefined,
    });
    const retry = r.headers.get("Retry-After") || "0";
    const delay = Math.max(
      Number(r.headers.get("Backoff")) || 0,
      Number.isFinite(+retry)
        ? +retry
        : Math.ceil((Date.parse(retry) - Date.now()) / 1000) || 0,
    );
    until = Date.now() + delay * 1000;
    if (write && (r.status >= 500 || r.status === 408))
      throw new Failure("write_unknown_recheck", delay || undefined);
    if (!r.ok) throw new Failure(libraryError(r.status), delay || undefined);
    return r;
  }
  const info = await decode(
    await call("/keys/current"),
    keyInfo,
    groupID === undefined
      ? "personal_library_required"
      : "group_library_required",
  );
  const { userID, access } = info;
  const groups = groupGrants.safeParse(access.groups);
  const grant = libraryGrant.safeParse(
    groupID === undefined ? access.user : groups.data?.[groupID],
  );
  if (!grant.success)
    throw new Failure(
      groupID === undefined
        ? "personal_library_required"
        : "group_library_required",
    );
  const base =
    groupID === undefined ? "/users/" + userID : "/groups/" + groupID;
  const canAdd = grant.data.write === true;
  async function page<T>(
    path: string,
    { offset, limit }: Pagination,
    schema: z.ZodType<T>,
    params = new URLSearchParams(),
  ) {
    params.set("limit", String(limit));
    params.set("start", String(offset));
    const response = await call(base + path + "?" + params);
    return decodePage(response, offset, limit, schema, {
      allowUndercount: path === "/tags",
    });
  }
  return {
    canAdd,
    itemLink: (k) => "https://www.zotero.org" + base + "/items/" + k,
    async getItem(k) {
      const row = await decode(
        await call(base + "/items/" + key.parse(k)),
        item,
        "invalid_item",
      );
      if (row.key !== k) throw new Failure("invalid_item");
      return row;
    },
    async readOrganization(k) {
      const row = await decode(
        await call(base + "/items/" + key.parse(k)),
        organizationItem,
        "invalid_item",
      );
      if (row.key !== k) throw new Failure("invalid_item");
      const { itemType, parentItem, deleted, collections, tags } = row.data;
      if (!isBibliographic(itemType) || parentItem || deleted)
        throw new Failure("unsupported_record");
      if (!collections || !tags) throw new Failure("invalid_item");
      return { version: row.version, collections, tags };
    },
    async checkCollection(k) {
      const row = await decode(
        await call(base + "/collections/" + key.parse(k)),
        collection,
        "invalid_collection",
      );
      if (row.key !== k) throw new Failure("invalid_collection");
    },
    async patchOrganization(k, patch, version) {
      if (!canAdd) throw new Failure("write_scope_required");
      const path = base + "/items/" + key.parse(k);
      const data = organizationPatch.parse(patch);
      const expected = String(itemVersion.parse(version));
      try {
        const response = await call(path, {
          method: "PATCH",
          data,
          version: expected,
        });
        if (response.status !== 204) throw new Failure("write_unknown_recheck");
      } catch (error) {
        if (error instanceof Failure) throw error;
        throw new Failure("write_unknown_recheck");
      }
    },
    async listCollections(args) {
      const { rows, total } = await page("/collections", args, collection);
      return {
        rows: rows.map(({ key, data }) => ({
          key,
          name: data.name,
          parentKey: data.parentCollection || null,
        })),
        total,
      };
    },
    async listTags(args) {
      const params = new URLSearchParams(
        args.query ? { q: tagSubstring(args.query), qmode: "contains" } : {},
      );

      const { rows, total } = await page("/tags", args, tag, params);
      return { rows: rows.map((row) => row.tag), total };
    },
    searchItems(args) {
      const { collection, tags, query: q, mode: qmode } = args;
      const path = collection
        ? "/collections/" + key.parse(collection) + "/items/top"
        : "/items/top";
      const params = new URLSearchParams(q ? { q, qmode } : {});
      params.set("itemType", "-attachment || note || annotation");
      // Repeated tag parameters mean AND. A leading hyphen otherwise means NOT.
      for (const tag of tags ?? [])
        params.append("tag", tag.startsWith("-") ? "\\" + tag : tag);

      return page(path, args, item, params);
    },
    async scanItems({ limit, offset }) {
      const response = await call(
        base + "/items/top?limit=" + limit + "&start=" + offset,
      );
      const version = response.headers.get("Last-Modified-Version");
      if (!version || !/^\d+$/.test(version))
        throw new Failure("library_changed");
      return { ...(await decodePage(response, offset, limit, item)), version };
    },
    async createItem({ record, tags, collection }, version) {
      if (!canAdd) throw new Failure("write_scope_required");
      if ("key" in record || !/^\d+$/.test(version))
        throw new Failure("invalid_item");
      const data = {
        ...record,
        tags: tags.map((tag) => ({ tag })),
        collections: collection ? [collection] : [],
      };
      try {
        const response = await call(base + "/items", {
          method: "POST",
          data: [data],
          version,
        });
        const reply = await decode(
          response,
          writeReply,
          "write_unknown_recheck",
        );
        if (!reply.successful?.["0"]) throw new Failure("item_rejected");
        return reply.successful["0"].key;
      } catch (error) {
        if (error instanceof Failure) throw error;
        throw new Failure("write_unknown_recheck");
      }
    },
  };
}
// Zotero wraps q in %...% for LIKE, but PHP considers "0" empty.
// Repeating the trailing wildcard keeps the same substring match.
function tagSubstring(query: string): string {
  return query === "0" ? "0%" : query.replace(/[\\%_]/g, "\\$&");
}
