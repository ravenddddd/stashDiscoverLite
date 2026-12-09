/**
 * Copied from Stash, ui/v2.5/src/components/Shared/DetailsPage/DetailTitle.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../../../stash; props are typed plainly. The
 * `pretitle` slot is the plugin's own (a source-only marker before the name);
 * upstream's `disambiguation` line is not copied.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
import { React } from "../../../stash";

export function DetailTitle(props: {
  name: string;
  classNamePrefix: string;
  /** Drawn before the name: the source-only marker. */
  pretitle?: unknown;
  children?: unknown;
}): unknown {
  return (
    <h2>
      {props.pretitle}
      <span className={`${props.classNamePrefix}-name`}>{props.name}</span>
      {props.children}
    </h2>
  );
}
