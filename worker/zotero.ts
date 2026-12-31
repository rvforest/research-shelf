import { z } from "zod";
export class Failure extends Error {
  retry?: number;
  constructor(code: string, retry?: number) {
    super(code);
    this.retry = retry;
  }
}
export const key = z.string().regex(/^[A-Z0-9]{8}$/);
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

const keyInfo = z.object({
  userID: z.number().int().positive(),
  access: z.object({
    user: z.object({
      library: z.literal(true),
      write: z.boolean().optional(),
    }),
  }),
});
const creator = z.looseObject({
  creatorType: z.string(),
  name: z.string().optional(),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
});
const text = z.string().optional();
const data = z.looseObject({
  itemType: z.string().min(1),
  title: text,
  creators: z.array(creator).optional(),
  date: text,
  DOI: text,
  url: text,
  archiveID: text,
  extra: text,
  abstractNote: text,
  tags: z.array(z.looseObject({ tag: z.string() })).optional(),
});
export type ItemData = z.infer<typeof data>;
export const item = z.object({ key, data });
type Page = { rows: z.infer<typeof item>[]; total: number };

/** Validate a JSON response without leaking provider payloads into errors. */
export async function decode<T>(
  response: Response,
  schema: z.ZodType<T>,
  code: string,
): Promise<T> {
  const raw: unknown = await response.json().catch(() => {
    throw new Failure(code);
  });
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new Failure(code);
  return parsed.data;
}

/** Require a decimal count. An empty page past the last result is valid. */
export async function readPage(
  response: Response,
  start: number,
  limit: number,
): Promise<Page> {
  const count = response.headers.get("Total-Results");
  if (!count || !/^\d+$/.test(count) || !Number.isSafeInteger(Number(count)))
    throw new Failure("invalid_page");
  const total = Number(count);
  const rows = await decode(response, z.array(item).max(limit), "invalid_page");
  if (rows.length > Math.max(0, total - start))
    throw new Failure("invalid_page");
  return { rows, total };
}
