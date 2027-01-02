import { Failure } from "../errors.ts";
import {
  compare,
  type Identity,
  type Match,
} from "../bibliography/identity.ts";
import type { StoredItem } from "../bibliography/model.ts";
import type { Library } from "./library.ts";
const scanLimit = 2000;
type Duplicate = {
  row: StoredItem;
  match: Extract<Match, { kind: "same" | "revision_mismatch" }>;
};
type ScanResult =
  { found: true; result: Duplicate } | { found: false; version: string };
/** Scan under a single library version. Never infer absence from a partial scan. */
export async function scan(c: Library, wanted: Identity): Promise<ScanResult> {
  let version = "",
    start = 0;
  let match: Duplicate | undefined;
  const seen = new Set<string>();
  let expected: number | undefined;
  for (;;) {
    const limit = Math.min(100, scanLimit - start);

    const {
      rows,
      total,
      version: current,
    } = await c.scanItems({ offset: start, limit });
    if (!current || (version && version !== current))
      throw new Failure("library_changed");
    version = current;
    if (expected !== undefined && total !== expected)
      throw new Failure("invalid_page");
    expected = total;
    for (const row of rows) {
      if (seen.has(row.key)) throw new Failure("invalid_page");
      seen.add(row.key);

      const result = compare(wanted, row.data);
      if (result.kind === "different") continue;
      if (result.kind === "conflict") throw new Failure("identifier_conflict");
      if (match) throw new Failure("ambiguous_identity");
      match = { row, match: result };
      // Keep the identifier shortcut. Explicit records must resolve to a unique item.
      if (wanted.kind === "identifier") return { found: true, result: match };
    }
    start += rows.length;
    if (start === total) break;
    if (!rows.length || start >= scanLimit)
      throw new Failure("duplicate_check_incomplete");
  }

  return match ? { found: true, result: match } : { found: false, version };
}
