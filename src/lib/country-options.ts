/**
 * The country list the filter's picker offers.
 *
 * Stash bundles `i18n-iso-countries`; the plugin does not carry that package,
 * so the labels are the platform's region names, in the reader's language.
 * The membership is the package's own code list — ISO 3166-1 alpha-2 plus XK
 * for Kosovo, which Stash shows — rather than a walk over AA–ZZ:
 * `Intl.DisplayNames` also names region codes that are not countries
 * (EU, UN, QO, AC, TA, ...), and those must stay out of the picker.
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

/** The country codes Stash's picker offers, in code order. */
// biome-ignore format: one row per letter block reads the list at a glance;
// the formatter would put every code on its own line.
const COUNTRY_CODES = [
  "AD", "AE", "AF", "AG", "AI", "AL", "AM", "AO", "AQ", "AR", "AS", "AT", "AU", "AW", "AX", "AZ",
  "BA", "BB", "BD", "BE", "BF", "BG", "BH", "BI", "BJ", "BL", "BM", "BN", "BO", "BQ", "BR", "BS",
  "BT", "BV", "BW", "BY", "BZ", "CA", "CC", "CD", "CF", "CG", "CH", "CI", "CK", "CL", "CM", "CN",
  "CO", "CR", "CU", "CV", "CW", "CX", "CY", "CZ", "DE", "DJ", "DK", "DM", "DO", "DZ", "EC", "EE",
  "EG", "EH", "ER", "ES", "ET", "FI", "FJ", "FK", "FM", "FO", "FR", "GA", "GB", "GD", "GE", "GF",
  "GG", "GH", "GI", "GL", "GM", "GN", "GP", "GQ", "GR", "GS", "GT", "GU", "GW", "GY", "HK", "HM",
  "HN", "HR", "HT", "HU", "ID", "IE", "IL", "IM", "IN", "IO", "IQ", "IR", "IS", "IT", "JE", "JM",
  "JO", "JP", "KE", "KG", "KH", "KI", "KM", "KN", "KP", "KR", "KW", "KY", "KZ", "LA", "LB", "LC",
  "LI", "LK", "LR", "LS", "LT", "LU", "LV", "LY", "MA", "MC", "MD", "ME", "MF", "MG", "MH", "MK",
  "ML", "MM", "MN", "MO", "MP", "MQ", "MR", "MS", "MT", "MU", "MV", "MW", "MX", "MY", "MZ", "NA",
  "NC", "NE", "NF", "NG", "NI", "NL", "NO", "NP", "NR", "NU", "NZ", "OM", "PA", "PE", "PF", "PG",
  "PH", "PK", "PL", "PM", "PN", "PR", "PS", "PT", "PW", "PY", "QA", "RE", "RO", "RS", "RU", "RW",
  "SA", "SB", "SC", "SD", "SE", "SG", "SH", "SI", "SJ", "SK", "SL", "SM", "SN", "SO", "SR", "SS",
  "ST", "SV", "SX", "SY", "SZ", "TC", "TD", "TF", "TG", "TH", "TJ", "TK", "TL", "TM", "TN", "TO",
  "TR", "TT", "TV", "TW", "TZ", "UA", "UG", "UM", "US", "UY", "UZ", "VA", "VC", "VE", "VG", "VI",
  "VN", "VU", "WF", "WS", "XK", "YE", "YT", "ZA", "ZM", "ZW",
] as const;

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
    for (const code of COUNTRY_CODES) {
      const label = names.of(code);
      // An unknown pair comes back as the code itself.
      if (!label || label === code || byLabel.has(label)) continue;
      byLabel.set(label, { value: code, label });
    }
  }
  const options = [...byLabel.values()];
  options.sort((a, b) => a.label.localeCompare(b.label));
  cache = { locale, options };
  return options;
}
