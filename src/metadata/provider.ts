import { Failure } from "../response.ts";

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
      "metadata_" + r.status,
      Number(r.headers.get("retry-after")) || undefined,
    );
  return r;
}
