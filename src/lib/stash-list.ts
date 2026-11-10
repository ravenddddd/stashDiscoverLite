/**
 * Stash's list filters as an address bar carries them.
 *
 * A native list at `/performers` takes criteria in repeated `c` parameters:
 * one JSON criterion each, with its braces turned into parentheses, then
 * `encodeURI` plus the six characters that would otherwise end or split the
 * query. This is the exact spelling Stash's own `getEncodedParams` writes, so
 * a link into a native list arrives with its filter chips shown and applied —
 * the destination is Stash's view of the data, with nothing here to keep in
 * step with it.
 */
import { appUrl } from "./url";

/** One criterion, encoded the way Stash writes it into a `c` parameter. */
export function encodeCriterion(criterion: unknown): string {
  const json = JSON.stringify(criterion)
    .replace(/\{/g, "(")
    .replace(/\}/g, ")");
  // `encodeURI` leaves these alone, and every one of them means something to
  // the query string around the criterion.
  return encodeURI(json)
    .replace(/\?/g, "%3F")
    .replace(/#/g, "%23")
    .replace(/&/g, "%26")
    .replace(/;/g, "%3B")
    .replace(/=/g, "%3D")
    .replace(/\+/g, "%2B");
}

/** The native list's address, with every criterion as its own `c`. */
export function stashListUrl(list: string, criteria: unknown[]): string {
  const query = criteria.map((one) => `c=${encodeCriterion(one)}`).join("&");
  return appUrl(`/${list}?${query}`);
}
