/**
 * The host around a scene card: the parts every list repeats.
 *
 * `SceneCard` is the prop-driven markup; this component owns the shell a
 * surface would otherwise copy — the card ref, the source's own scene URL for
 * a middle click, the duration overlay, and the item the modal reads back
 * from the DOM (`__sdlItem`). A surface supplies the view and its handlers
 * (open, selection) and nothing else.
 */
import { React } from "@/ui/react";
import { SceneCard } from "@/ui/scene-card";
import type { SceneCardView } from "@/ui/scene-card-view";
import { boxWebBase } from "@/lib/box-url";

export interface SceneCardHostProps {
  view: SceneCardView;
  /** The row the card was built from; the modal reads it back. */
  item: unknown;
  /** The source; defaults to the item's `endpoint`. */
  endpoint?: string;
  selected?: boolean;
  /** The card was clicked; `element` is the card's DOM node. */
  onOpen?(item: unknown, element: HTMLDivElement | null): void;
  onSelectedChanged?(selected: boolean, shiftKey: boolean): void;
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
  const cardRef = React.useRef<HTMLDivElement | null>(null);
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
      selected={props.selected}
      onClick={
        props.onOpen
          ? () => props.onOpen?.(props.item, cardRef.current)
          : undefined
      }
      onSelectedChanged={props.onSelectedChanged}
      elementRef={(element) => {
        cardRef.current = element;
        if (element) {
          (element as HTMLDivElement & { __sdlItem?: unknown }).__sdlItem =
            props.item;
        }
      }}
    />
  );
}
