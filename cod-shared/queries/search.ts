/**
 * Search helpers shared by list queries.
 *
 * `searchIn` is what a list's search box means: the words anywhere in a text
 * column, and a phone however it was typed or pasted ("+213 555 12 34 56",
 * "0555-12-34-56") in a phone column, which stores "0555123456".
 *
 * D1 caps a LIKE/GLOB pattern at 50 bytes (verified: longer patterns fail
 * with "LIKE or GLOB pattern too complex"). Dashboard searches wrap user
 * input as `%term%`, so the term itself must stay ≤ 48 bytes. Truncation is
 * UTF-8-boundary-safe — a cut mid multi-byte character would produce an
 * invalid pattern string.
 */

import { like, or, type AnyColumn, type SQL } from "drizzle-orm";

const LIKE_PATTERN_MAX_BYTES = 50;
const WILDCARD_BYTES = 2;

export function safeLikeTerm(term: string): string {
  const maxTermBytes = LIKE_PATTERN_MAX_BYTES - WILDCARD_BYTES;
  const encoder = new TextEncoder();
  if (encoder.encode(term).length <= maxTermBytes) return term;

  let out = "";
  let bytes = 0;
  for (const ch of term) {
    const chBytes = encoder.encode(ch).length;
    if (bytes + chBytes > maxTermBytes) break;
    out += ch;
    bytes += chBytes;
  }
  return out;
}

/** What was typed, the way phones are stored: separators left out and the country code as 0. Anything that is not a phone number stays as typed. */
export function phoneAsStored(typed: string): string {
  const digits = typed.replace(/[\s\-().]/g, "");
  return /^\+?\d+$/.test(digits) ? digits.replace(/^(?:\+2130?|(?:00)?213(?=[567]\d{8}$))/, "0") : typed;
}

const contains = (column: AnyColumn, term: string) => like(column, `%${safeLikeTerm(term)}%`);

/** The rows a search finds: in a text column as typed, in a phone column as stored. Undefined, so no condition, when nothing was typed. */
export function searchIn(search: string | undefined, columns: { text: readonly AnyColumn[]; phones?: readonly AnyColumn[] }): SQL | undefined {
  const typed = search?.trim();
  if (!typed) return undefined;
  return or(...columns.text.map((column) => contains(column, typed)), ...(columns.phones ?? []).map((column) => contains(column, phoneAsStored(typed))));
}
