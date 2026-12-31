import { z } from "zod";
export class Failure extends Error {
  retry?: number;
  constructor(code: string, retry?: number) {
    super(code);
    this.retry = retry;
  }
}
export const key = z.string().regex(/^[A-Z0-9]{8}$/);
export const query = z.strictObject({
  query: z.string().trim().min(1).max(250),
  limit: z.number().int().min(1).max(50).default(10),
  offset: z.number().int().min(0).max(1000000).default(0),
  mode: z.enum(["titleCreatorYear", "everything"]).default("titleCreatorYear"),
});
export type Client = {
  canAdd?: boolean;
  library: { id: string };
  request: (
    path: string,
    write?: { data: object; version: string },
  ) => Promise<Response>;
};
export async function client(token: string, send = fetch): Promise<Client> {
  let until = 0;
  async function call(path: string, write?: { data: object; version: string }) {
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
    if (!r.ok)
      throw new Failure(
        r.status === 412 ? "conflict" : "zotero_" + r.status,
        delay || undefined,
      );
    return r;
  }
  const { userID, access } = await (await call("/keys/current")).json();
  if (!Number.isSafeInteger(userID) || userID <= 0 || !access?.user?.library)
    throw new Failure("personal_library_required");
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
export async function search(c: Client, input: z.input<typeof query>) {
  const { query: q, limit, offset, mode: qmode } = query.parse(input);
  const r = await c.request(
    "/items/top?" +
      new URLSearchParams({
        q,
        qmode,
        limit: String(limit),
        start: String(offset),
        itemType: "-attachment || note || annotation",
      }),
  );
  const rows = await r.json();
  const total = Number(r.headers.get("Total-Results") ?? NaN);
  if (
    !Number.isSafeInteger(total) ||
    !Array.isArray(rows) ||
    rows.length > limit
  )
    throw new Failure("invalid_page");
  const items = rows.map(
    ({ key, data: { title, creators, date, itemType, DOI, url } }) => ({
      item_key: key,
      title,
      creators,
      date,
      itemType,
      DOI,
      url,
    }),
  );
  return {
    items,
    total,
    next_offset:
      items.length && offset + items.length < total
        ? offset + items.length
        : null,
  };
}
export async function get(c: Client, k: string) {
  const { data } = await (await c.request("/items/" + key.parse(k))).json();
  if (!data || ["attachment", "note", "annotation"].includes(data.itemType))
    throw new Failure("unsupported_record");
  return { item_key: k, metadata: data };
}
export const fixture: Client = {
  library: { id: "fixture" },
  async request(path, w) {
    if (w) throw new Failure("read_only");
    const row = {
      key: "TEST2345",
      data: {
        title: "Synthetic telescope observations",
        itemType: "journalArticle",
        date: "2025",
        creators: [{ name: "Fixture Lab", creatorType: "author" }],
        tags: [{ tag: "example" }],
        abstractNote: "Synthetic data only.",
      },
    };
    if (path === "/items/" + row.key) return Response.json(row);
    if (!path.startsWith("/items/top?")) throw new Failure("zotero_404");
    const p = new URLSearchParams(path.split("?")[1]);
    const hit = JSON.stringify(row.data)
      .toLowerCase()
      .includes(p.get("q")!.toLowerCase());
    return Response.json(hit && p.get("start") === "0" ? [row] : [], {
      headers: { "Total-Results": hit ? "1" : "0" },
    });
  },
};
