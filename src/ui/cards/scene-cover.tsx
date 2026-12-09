/**
 * The card cover.
 *
 * A cached file is used when the last sync downloaded one; otherwise the
 * source URL is shown directly. There is no on-render download and no swap:
 * the next load of the list picks up the local path from the catalog row.
 */
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";
import { localImage } from "@/lib/image-cache";

export function SceneCover(props: {
  /** The first image the source listed, if it listed one. */
  url?: string;
  /** The card's title, for the alt text. */
  alt?: string;
}): unknown {
  const url = props.url ?? "";
  const src = url ? localImage(url) || url : "";

  if (!src) return null;

  return (
    <img
      className="scene-card-preview-image"
      loading="lazy"
      alt={props.alt ?? ""}
      src={src}
    />
  );
}
