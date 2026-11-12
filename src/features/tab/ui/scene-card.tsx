/**
 * The tab's card list.
 *
 * The card itself is the shared `@/ui/scene-card`; this file only maps the tab
 * store's entries onto it and re-exports the grid the pane renders.
 */
import type { CardEntry } from "@/features/tab/state/tab-view";
import { getTabViewHandlers, useTabView } from "@/features/tab/state/tab-view";
import { boxWebBase } from "@/lib/box-url";
import { React } from "@/ui/react";
import { SceneCard } from "@/ui/scene-card";
import { SceneGrid as SharedSceneGrid } from "@/ui/scene-list";

function TabSceneCard({ entry }: { entry: CardEntry }): unknown {
  const cardRef = React.useRef<HTMLDivElement | null>(null);
  const item = entry.item as {
    endpoint?: string;
    scene?: { id?: string | number; duration?: number };
  } | null;
  const endpoint = String(item?.endpoint ?? "");
  // The middle-click destination is the source's own scene page; a plain
  // click still opens the modal.
  const url =
    endpoint && item?.scene?.id !== undefined && item.scene.id !== null
      ? `${boxWebBase(endpoint)}/scenes/${encodeURIComponent(String(item.scene.id))}`
      : undefined;

  return (
    <SceneCard
      view={entry.view}
      endpoint={endpoint}
      url={url}
      durationSeconds={Number(item?.scene?.duration) || 0}
      selected={entry.selected}
      onClick={() => getTabViewHandlers().onCard?.(entry.item, cardRef.current)}
      onSelectedChanged={(selected, shiftKey) =>
        getTabViewHandlers().onSelectedChanged?.(entry.item, selected, shiftKey)
      }
      elementRef={(element) => {
        cardRef.current = element;
        if (element) {
          (element as HTMLDivElement & { __sdlItem?: unknown }).__sdlItem =
            entry.item;
        }
      }}
    />
  );
}

export function SceneGrid(props: {
  /** The grid element, for the scene dialog's page turn (`ui/scene-list`). */
  gridRef?: { current: HTMLDivElement | null };
}): unknown {
  const state = useTabView((view) => view.cards);

  if (!state.visible) return null;

  return (
    <SharedSceneGrid
      zoom={state.zoom}
      gridRef={(element) => {
        if (props.gridRef) props.gridRef.current = element;
      }}
    >
      {state.cards.map((entry) => (
        <TabSceneCard key={entry.key} entry={entry} />
      ))}
    </SharedSceneGrid>
  );
}
