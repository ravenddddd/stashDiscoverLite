/**
 * The tab's card list.
 *
 * The card itself is the shared `@/ui/cards/scene-card`; this file only maps the
 * pane's entries onto it and re-exports the grid the pane renders.
 */
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";
import { SceneCardHost } from "@/ui/cards/scene-card-host";
import { SceneGrid as SharedSceneGrid } from "@/ui/scene-list/view";
import type { SceneCardView } from "@/ui/cards/scene-card-view";
import { getTabHandlers } from "../state/handlers";

/** One row of the grid: the item the dialog sees and the view the card draws. */
export interface TabCard {
  key: string;
  item: unknown;
  view: SceneCardView;
}

function TabSceneCard({ entry }: { entry: TabCard }): unknown {
  return (
    <SceneCardHost
      view={entry.view}
      item={entry.item}
      onOpen={(item) => getTabHandlers().onCard?.(item)}
    />
  );
}

export function SceneGrid(props: { cards: TabCard[]; zoom: number }): unknown {
  return (
    <SharedSceneGrid zoom={props.zoom}>
      {props.cards.map((entry) => (
        <TabSceneCard key={entry.key} entry={entry} />
      ))}
    </SharedSceneGrid>
  );
}
