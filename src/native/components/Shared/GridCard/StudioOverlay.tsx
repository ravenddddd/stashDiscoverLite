/**
 * Copied from Stash, ui/v2.5/src/components/Shared/GridCard/StudioOverlay.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: a plain anchor and a link passed in. A router `Link` is not
 * usable here: the card is also rendered by the injected tab, whose React root
 * sits outside Stash's router, where a Link has no context and throws. As in
 * native, the studio's logo stands in for the name when the source has one;
 * otherwise the name is the text.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
import { React } from "../../../stash";

export function StudioOverlay(props: {
  name: string;
  /** The studio's logo URL; the name is shown when empty. */
  image?: string | null;
  /** The studio's page on this plugin, as an absolute URL. */
  href: string;
  disabled?: boolean;
}): unknown {
  if (!props.name && !props.image) return null;
  return (
    <div className="studio-overlay">
      <a
        href={props.href}
        title={props.name || undefined}
        onClick={(event: { preventDefault(): void }) => {
          if (props.disabled) event.preventDefault();
        }}
      >
        {props.image ? (
          <img
            className="image-thumbnail"
            loading="lazy"
            alt={props.name}
            src={props.image}
          />
        ) : (
          props.name
        )}
      </a>
    </div>
  );
}
