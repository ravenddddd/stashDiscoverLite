/**
 * Country codes and their names.
 *
 * A stash-box stores either an ISO-2 code or a full country name depending on
 * the source; the UI can only draw a flag for the former. The name comes from
 * the browser's own `Intl.DisplayNames`, so it follows the locale without a
 * country table of our own.
 */

/** The ISO-2 code inside a value, uppercased; `""` when there is none. */
export function countryCodeOf(value: unknown): string {
  const code = String(value ?? "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "");
  return code.length === 2 ? code : "";
}

interface DisplayNamesLike {
  of(code: string): string | undefined;
}

type DisplayNamesCtor = new (
  locales: readonly string[],
  options: { type: "region" }
) => DisplayNamesLike;

/** The region's name in `locale`, or the code when the runtime has no ICU data. */
export function regionName(code: string, locale: string): string {
  if (typeof Intl === "undefined") return code;
  const DisplayNames = (Intl as unknown as { DisplayNames?: DisplayNamesCtor })
    .DisplayNames;
  if (typeof DisplayNames !== "function") return code;
  try {
    return new DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    // Unsupported locale or an invalid region code.
    return code;
  }
}
