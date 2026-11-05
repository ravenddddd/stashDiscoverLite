// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * Copied from Stash, ui/v2.5/src/components/Shared/GridCard/StudioOverlay.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: a plain anchor instead of the router Link; without Stash's
 * configuration context the overlay always shows the studio name, which is
 * also what native does when the studio has no image (the catalog stores none).
 */
import { React } from "./stash";

export function StudioOverlay(props: {
  studio: { id: string; name: string; image_path?: string | null } | null;
  disabled?: boolean;
}): unknown {
  if (!props.studio) return null;
  return (
    <div className="studio-overlay">
      <a
        href={`/studios/${props.studio.id}`}
        onClick={(event: { preventDefault(): void }) => {
          if (props.disabled) event.preventDefault();
        }}
      >
        {props.studio.name}
      </a>
    </div>
  );
}
