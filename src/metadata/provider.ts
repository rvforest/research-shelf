import { Failure } from "../errors.ts";

export const clean = (v: unknown): string =>
  typeof v === "string"
    ? v
        .replace(/<[^>]*>/g, "")
        .replace(/\s+/g, " ")
        .trim()
    : "";

/** Fetch public metadata without credentials or redirects. */
export async function fetchMetadata(
  url: string,
  send: typeof fetch,
): Promise<Response> {
  const r = await send(url, {
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok)
    throw new Failure(
      r.status === 429
        ? "rate_limited"
        : r.status === 404
          ? "metadata_not_found"
          : "metadata_failure",
      Number(r.headers.get("retry-after")) || undefined,
    );
  return r;
}
