// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * Copied from Stash, ui/v2.5/src/components/Shared/GridCard/StudioOverlay.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: a plain anchor instead of the router Link, and the link is
 * passed in. As in native, the studio's logo stands in for the name when the
 * source has one; otherwise the name is the text.
 */
import { React } from "./stash";

export function StudioOverlay(props: {
  name: string;
  /** The studio's logo URL; the name is shown when empty. */
  image?: string | null;
  /** The studio page on the source. */
  href: string;
  disabled?: boolean;
}): unknown {
  if (!props.name && !props.image) return null;
  return (
    <div className="studio-overlay">
      <a
        href={props.href}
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
