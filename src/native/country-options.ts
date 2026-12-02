/**
 * The country list the filter's picker offers.
 *
 * Stash bundles `i18n-iso-countries`; the plugin does not carry that package,
 * so the same list is built from the platform's region names over the ISO
 * 3166 alpha-2 range. The labels are the reader's language, the values are
 * the alpha-2 codes, exactly the pair Stash's own `getCountries` returns.
 */
import { getLocale } from "@/lib/i18n";

export interface CountryOption {
  label: string;
  value: string;
}

/** The country's name in the reader's language, or the code itself. */
export function countryName(iso: string): string {
  try {
    const locale = getLocale() || undefined;
    return (
      new Intl.DisplayNames(locale, { type: "region" }).of(iso.toUpperCase()) ??
      iso
    );
  } catch {
    return iso;
  }
}

let cache: { locale: string; options: CountryOption[] } | null = null;

export function getCountries(): CountryOption[] {
  const locale = getLocale() || "";
  if (cache && cache.locale === locale) return cache.options;

  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames(locale || undefined, { type: "region" });
  } catch {
    names = null;
  }
  // A few codes alias the same region (`TL`/`TP`); the first in code order
  // wins, which is the ISO one in practice, so the menu has no repeats.
  const byLabel = new Map<string, CountryOption>();
  if (names) {
    for (let first = 65; first <= 90; first++) {
      for (let second = 65; second <= 90; second++) {
        const code = String.fromCharCode(first, second);
        // User-assigned and private-use codes are not countries.
        if (code === "ZZ" || code === "XA" || code === "XB") continue;
        const label = names.of(code);
        // An unknown pair comes back as the code itself.
        if (!label || label === code || byLabel.has(label)) continue;
        byLabel.set(label, { value: code, label });
      }
    }
  }
  const options = [...byLabel.values()];
  options.sort((a, b) => a.label.localeCompare(b.label));
  cache = { locale, options };
  return options;
}
