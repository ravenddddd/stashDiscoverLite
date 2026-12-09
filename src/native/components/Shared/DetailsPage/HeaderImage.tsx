/**
 * Copied from Stash, ui/v2.5/src/components/Shared/DetailsPage/HeaderImage.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../../../stash; props are typed plainly.
 */
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "../../../stash";

export function HeaderImage(props: { children?: unknown }): unknown {
  return <div className="detail-header-image">{props.children}</div>;
}
