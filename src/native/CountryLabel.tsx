// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * `CountryLabel` from Stash, ui/v2.5/src/components/Shared/CountryLabel.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: the name comes from `CountryFlag`'s platform-backed
 * `countryName` instead of Stash's bundled table; the alpha-2-only rule is
 * native's (a longer value is printed as it is).
 */
import { countryName, CountryFlag } from "./CountryFlag";
import { React } from "./stash";

export function CountryLabel(props: {
  country?: string;
  showFlag?: boolean;
}): unknown {
  const iso = String(props.country ?? "").trim();
  const label = iso.length === 2 ? (countryName(iso) ?? iso) : iso || undefined;

  return (
    <div>
      {props.showFlag !== false && iso ? (
        <CountryFlag className="mr-2" country={iso} />
      ) : null}
      <span>{label}</span>
    </div>
  );
}
