// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * `CountryFlag` from Stash, ui/v2.5/src/components/Shared/CountryFlag.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: the name comes from the platform's `Intl.DisplayNames` instead
 * of Stash's bundled country table, resolved with the reader's language the
 * same way Stash passes its locale (an unknown code shows the code rather
 * than nothing). Everything else is native: `includeName` prints that name
 * before the flag, `includeOverlay` wraps the flag in Stash's Bootstrap
 * tooltip, which shows the name.
 */
import { getLocale } from "@/lib/i18n";
import { OverlayTrigger, React, Tooltip } from "./stash";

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

export function CountryFlag(props: {
  country?: string | null;
  className?: string;
  /** Draw the country's name before the flag. */
  includeName?: boolean;
  /** Wrap the flag in Stash's tooltip, which shows the country's name. */
  includeOverlay?: boolean;
}): unknown {
  const iso = String(props.country ?? "").trim();
  if (!iso) return null;
  const name = countryName(iso);
  const flagClass = [props.className ?? "", `fi fi-${iso.toLowerCase()}`]
    .filter(Boolean)
    .join(" ");
  const flag = <span className={flagClass} />;

  return (
    <>
      {props.includeName ? name : ""}
      {props.includeOverlay ? (
        <OverlayTrigger
          overlay={<Tooltip id={`${iso}-tooltip`}>{name}</Tooltip>}
        >
          {flag}
        </OverlayTrigger>
      ) : (
        flag
      )}
    </>
  );
}
