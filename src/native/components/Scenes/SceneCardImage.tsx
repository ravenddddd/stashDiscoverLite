/**
 * Copied from Stash, ui/v2.5/src/components/Scenes/SceneCard.tsx
 * (ScenePreview, SceneSpecsOverlay, SceneCardImage)
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: the cover is a slot so the plugin keeps its image-fallback /
 * negative-cache logic; there is no preview video, vtt or interactive heatmap
 * in the catalog, so those branches are omitted; the specs read the catalog's
 * duration instead of a local file; the rating banner is not copied — the
 * catalog carries no rating. Only `SceneCardImage` is exported; the two
 * helpers are its private parts.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
import { React } from "../../stash";

function ScenePreview(props: { imageSlot: unknown }): unknown {
  return <div className="scene-card-preview">{props.imageSlot}</div>;
}

function SceneSpecsOverlay(props: { duration?: number }): unknown {
  const duration = props.duration ?? 0;
  if (duration <= 0) return null;
  const hours = Math.floor(duration / 3600);
  const minutes = Math.floor((duration % 3600) / 60);
  const seconds = duration % 60;
  const timestamp =
    hours > 0
      ? `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
      : `${minutes}:${String(seconds).padStart(2, "0")}`;
  return (
    <div className="scene-specs-overlay">
      <span className="overlay-duration">{timestamp}</span>
    </div>
  );
}

export function SceneCardImage(props: {
  imageSlot: unknown;
  duration?: number;
}): unknown {
  return (
    <>
      <ScenePreview imageSlot={props.imageSlot} />
      <SceneSpecsOverlay duration={props.duration} />
    </>
  );
}
