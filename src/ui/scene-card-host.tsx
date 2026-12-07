// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * The host around a scene card: the parts every list repeats.
 *
 * `SceneCard` is the prop-driven markup; this component owns the shell a
 * surface would otherwise copy — the source's own scene URL for a middle
 * click and the duration overlay. The item is not kept on the element: lists
 * register their rows (`ui/scene-list/pager`). A surface supplies the view
 * and its open handler and nothing else.
 */
import { React } from "@/ui/react";
import { SceneCard } from "@/ui/scene-card";
import type { SceneCardView } from "@/ui/scene-card-view";
import { boxWebBase } from "@/lib/box-url";

export interface SceneCardHostProps {
  view: SceneCardView;
  /** The row the card was built from; the dialog reads it back. */
  item: unknown;
  /** The source; defaults to the item's `endpoint`. */
  endpoint?: string;
  /** The card was clicked. */
  onOpen?(item: unknown): void;
}

function sourceOf(item: unknown): {
  endpoint: string;
  sceneId: unknown;
  duration: number;
} {
  const row = item as {
    endpoint?: unknown;
    scene?: { id?: unknown; duration?: unknown };
  } | null;
  return {
    endpoint: String(row?.endpoint ?? ""),
    sceneId: row?.scene?.id,
    duration: Number(row?.scene?.duration) || 0,
  };
}

export function SceneCardHost(props: SceneCardHostProps): unknown {
  const source = sourceOf(props.item);
  const endpoint = props.endpoint ?? source.endpoint;
  const url =
    endpoint && source.sceneId !== undefined && source.sceneId !== null
      ? `${boxWebBase(endpoint)}/scenes/${encodeURIComponent(String(source.sceneId))}`
      : undefined;

  return (
    <SceneCard
      view={props.view}
      endpoint={endpoint}
      url={url}
      durationSeconds={source.duration}
      onClick={props.onOpen ? () => props.onOpen?.(props.item) : undefined}
    />
  );
}
