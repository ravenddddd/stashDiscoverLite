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

export interface CoverItem {
  images?: Array<{ url?: string }>;
  scene?: { title?: string; code?: string };
}

export function SceneCover(props: { item: unknown }): unknown {
  const item = props.item as CoverItem;
  const url = (item.images ?? []).find((image) => image?.url)?.url ?? "";
  const src = localImage(url) || url;

  if (!src) return null;

  return (
    <img
      className="scene-card-preview-image"
      loading="lazy"
      alt={item.scene?.title || item.scene?.code || ""}
      src={src}
    />
  );
}
