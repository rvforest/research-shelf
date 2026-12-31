import { Failure, decode } from "../response.ts";
import { keyInfo } from "./schemas.ts";

type CreateRequest = { data: object; version: string };
export type Client = {
  canAdd?: boolean;
  library: { id: string };
  request: (path: string, write?: CreateRequest) => Promise<Response>;
};
/** Resolve a personal library from the key. Backoff applies within this invocation. */
export async function client(token: string, send = fetch): Promise<Client> {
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
    "personal_library_required",
  );
  const { userID, access } = info;
  return {
    library: { id: String(userID) },
    canAdd: access.user.write === true,
    request: (p, w) => {
      if (
        w &&
        (access.user.write !== true ||
          p !== "/items" ||
          "key" in w.data ||
          !/^\d+$/.test(w.version))
      )
        throw new Failure("read_only");
      return call("/users/" + userID + p, w);
    },
  };
}
