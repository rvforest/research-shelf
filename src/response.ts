import type { z } from "zod";

export class Failure extends Error {
  retry?: number;
  constructor(code: string, retry?: number) {
    super(code);
    this.retry = retry;
  }
}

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
