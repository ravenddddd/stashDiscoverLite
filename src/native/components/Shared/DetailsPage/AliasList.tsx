/**
 * Copied from Stash, ui/v2.5/src/components/Shared/DetailsPage/AliasList.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../../../stash; props are typed plainly.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
import { React } from "../../../stash";

export function AliasList(props: { aliases?: string[] }): unknown {
  if (!props.aliases?.length) return null;
  return (
    <div>
      <span className="alias-head">{props.aliases.join(", ")}</span>
    </div>
  );
}
