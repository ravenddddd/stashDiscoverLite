// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * Copied from Stash, ui/v2.5/src/components/Scenes/SceneCard.tsx
 * (ScenePreview, RatingBanner use, SceneSpecsOverlay, SceneCardImage)
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: the cover is a slot so the plugin keeps its image-fallback /
 * negative-cache logic; there is no preview video, vtt or interactive heatmap
 * in the catalog, so those branches are omitted; the specs read the catalog's
 * duration instead of a local file; RatingBanner keeps the native markup.
 */
import { t } from "../lib/i18n";
import { React } from "./stash";

export function ScenePreview(props: {
  imageSlot: unknown;
  video?: string;
}): unknown {
  return (
    <div className="scene-card-preview">
      {props.imageSlot}
      {props.video ? (
        <video
          disableRemotePlayback
          playsInline
          muted
          className="scene-card-preview-video"
          loop
          preload="none"
          src={props.video}
        />
      ) : null}
    </div>
  );
}

export function SceneSpecsOverlay(props: { duration?: number }): unknown {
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

export function RatingBanner(props: { rating?: number | null }): unknown {
  if (!props.rating) return null;
  return (
    <div
      className={`rating-banner rating-100-${Math.trunc(props.rating / 5)}`}
      data-rating100={props.rating}
      data-rating-system="stars"
      style={{ "--rating-100": props.rating } as Record<string, unknown>}
    >
      {t("card.rating")}: {Math.trunc(props.rating / 5)}
    </div>
  );
}

export function SceneCardImage(props: {
  imageSlot: unknown;
  duration?: number;
  rating?: number | null;
}): unknown {
  return (
    <>
      <ScenePreview imageSlot={props.imageSlot} />
      <RatingBanner rating={props.rating} />
      <SceneSpecsOverlay duration={props.duration} />
    </>
  );
}
