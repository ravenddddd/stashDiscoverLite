/**
 * The Discover page's scene card, rendered with the shared native card.
 *
 * The card markup, the popovers and the overlays are the same ones the
 * performer tab renders (`@/ui/cards/scene-card`); this module supplies what is
 * specific to the page: the library-performer marker and the click that opens
 * the scene dialog. The grid around it is the shared one, so a list and an
 * overview module lay their cards out the same way. A host with its own dialog
 * surface supplies `onOpen`; the default routes the repaint back to a page.
 */
import { currentRibbonKinds } from "@/config/card-ribbon";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";
import { SceneCardHost } from "@/ui/cards/scene-card-host";
import { buildSceneCardView } from "@/ui/cards/scene-card-view";
import { openSceneDialog } from "@/features/dialog/controller";
import { decisionKindOf } from "@/stores/decisions";

/** One row of a grid: a box scene plus the source it came from. */
export interface SceneItem {
  endpoint: string;
  scene: {
    id: string | number;
    release_date?: string | null;
    [key: string]: unknown;
  };
  hasLocalPerformer?: boolean;
  /** owned | wanted | hidden | none, from the catalog read. */
  state?: string;
  [key: string]: unknown;
}

/** A stable key for a scene card: its source and its scene id. */
export function sceneCardKey(item: SceneItem, index: number): string {
  return `${String(item.endpoint)}:${String(item.scene?.id ?? index)}`;
}

function viewFor(item: SceneItem, zoom: number) {
  const view = buildSceneCardView(
    item as unknown as Parameters<typeof buildSceneCardView>[0],
    {
      zoom,
      showHidden: false,
      hidden: false,
      owned: item.state === "owned",
      decision: decisionKindOf(
        String(item.endpoint ?? ""),
        String(item.scene.id ?? "")
      ),
      ribbon: currentRibbonKinds(),
    }
  );
  return view;
}

export function DiscoverSceneCard({
  item,
  zoom = 0,
  onOpen,
}: {
  item: SceneItem;
  /** The card's zoom class; the overview's rows pin 1, as native's do. */
  zoom?: number;
  /** The host's open action; defaults to the page's own dialog path. */
  onOpen?(item: SceneItem): void;
}): unknown {
  return (
    <SceneCardHost
      view={viewFor(item, zoom)}
      item={item}
      endpoint={item.endpoint}
      onOpen={(entry) =>
        // The item itself is passed through unchanged: the list registry
        // matches rows by identity.
        onOpen
          ? onOpen(entry as SceneItem)
          : openSceneDialog(entry as SceneItem, { fromPage: true })
      }
    />
  );
}
