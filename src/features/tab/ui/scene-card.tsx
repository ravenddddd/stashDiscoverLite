// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * The tab's card list.
 *
 * The card itself is the shared `@/ui/scene-card`; this file only maps the tab
 * store's entries onto it and re-exports the grid the pane renders.
 */
import type { CardEntry } from "@/features/tab/state/tab-view";
import { getTabViewHandlers, useTabView } from "@/features/tab/state/tab-view";
import { React } from "@/ui/react";
import { SceneCardHost } from "@/ui/scene-card-host";
import { SceneGrid as SharedSceneGrid } from "@/ui/scene-list";

function TabSceneCard({ entry }: { entry: CardEntry }): unknown {
  return (
    <SceneCardHost
      view={entry.view}
      item={entry.item}
      selected={entry.selected}
      onOpen={(item, element) => getTabViewHandlers().onCard?.(item, element)}
      onSelectedChanged={(selected, shiftKey) =>
        getTabViewHandlers().onSelectedChanged?.(entry.item, selected, shiftKey)
      }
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
