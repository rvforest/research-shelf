import type { z } from "zod";
import { Failure, type ErrorCode } from "./errors.ts";
/** Validate a JSON response without leaking provider payloads into errors. */
export async function decode<T>(
  response: Response,
  schema: z.ZodType<T>,
  code: ErrorCode,
): Promise<T> {
  const raw: unknown = await response.json().catch(() => {
    throw new Failure(code);
  });
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new Failure(code);
  return parsed.data;
}
