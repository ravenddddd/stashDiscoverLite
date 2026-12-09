// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * Copied from Stash, ui/v2.5/src/components/Performers/GenderIcon.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: the gender arrives as the catalog's string rather than Stash's
 * generated enum; the glyphs come from the bridge's FontAwesome; the label is
 * Stash's own `gender_types.*` sentence via `tn` (which reads the host
 * catalog first); and a `tip` wrapper may be passed in — the plugin's `Tip`
 * lives under `ui/`, which a copy may not import, so the caller supplies the
 * wrapping when it wants one.
 */
import { tn } from "@/lib/i18n";
import {
  Icon,
  React,
  faMars,
  faNonBinary,
  faTransgenderAlt,
  faVenus,
} from "../../stash";

function genderIcon(gender: string): unknown {
  switch (gender) {
    case "MALE":
      return faMars;
    case "FEMALE":
      return faVenus;
    case "NON_BINARY":
      return faNonBinary;
    default:
      return faTransgenderAlt;
  }
}

export function GenderIcon(props: {
  gender?: string | null;
  className?: string;
  tip?: (content: unknown, label: string) => unknown;
}): unknown {
  const gender = String(props.gender ?? "").toUpperCase();
  if (!gender) return null;
  const label = tn(`gender_types.${gender}`);
  const node = (
    <span role="img" aria-label={label}>
      <Icon
        data-gender={gender}
        className={props.className ?? "gender-icon"}
        icon={genderIcon(gender)}
      />
    </span>
  );
  if (props.tip) return props.tip(node, label);
  return React.cloneElement(node as Record<string, unknown>, { title: label });
}
