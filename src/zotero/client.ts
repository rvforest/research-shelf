import { Failure, decode } from "../response.ts";
import { keyInfo, libraryGrant } from "./schemas.ts";

import { z } from "zod";

const groupGrants = z.record(z.string(), z.unknown());
export type Library = { id: string; kind?: "group" };

type CreateRequest = { data: object; version: string };
export type Client = {
  canAdd?: boolean;
  library: Library;
  request: (path: string, write?: CreateRequest) => Promise<Response>;
};
/** Resolve one library from deployment configuration and scoped key grants. */
export async function client(
  token: string,
  send = fetch,
  groupID?: string,
): Promise<Client> {
  if (
    groupID !== undefined &&
    (!/^[1-9][0-9]*$/.test(groupID) || !Number.isSafeInteger(Number(groupID)))
  )
    throw new Failure("invalid_group_id");
  let until = 0;
  async function call(path: string, write?: CreateRequest) {
    if (Date.now() < until)
      throw new Failure("backoff", Math.ceil((until - Date.now()) / 1000));
    const r = await send("https://api.zotero.org" + path, {
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      method: write ? "POST" : "GET",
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
      body: write ? JSON.stringify([write.data]) : undefined,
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
    if (!r.ok)
      throw new Failure(
        r.status === 412 ? "conflict" : "zotero_" + r.status,
        delay || undefined,
      );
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
  const library: Library =
    groupID === undefined
      ? { id: String(userID) }
      : { id: groupID, kind: "group" };
  const prefix =
    (library.kind === "group" ? "/groups/" : "/users/") + library.id;
  const canAdd = grant.data.write === true;
  return {
    library,
    canAdd,
    request: (p, w) => {
      if (
        w &&
        (!canAdd ||
          p !== "/items" ||
          "key" in w.data ||
          !/^\d+$/.test(w.version))
      )
        throw new Failure("read_only");
      return call(prefix + p, w);
    },
  };
}
