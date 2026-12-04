// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * The Discover page's scene card, rendered with the shared native card.
 *
 * The card markup, the popovers and the overlays are the same ones the
 * performer tab renders (`@/ui/scene-card`); this module supplies what is
 * specific to the page: the library-performer marker and the click that opens
 * the scene modal. The grid around it is the shared one, so a list and an
 * overview module lay their cards out the same way.
 */
import { currentRibbonKinds } from "@/config/card-ribbon";
import { React } from "@/ui/react";
import { SceneCardHost } from "@/ui/scene-card-host";
import { buildSceneCardView } from "@/ui/scene-card-view";
import { openModal } from "@/features/modal/controller";
import { kindOf } from "@/stores/decisions";

/** One row of a grid: a box scene plus the source it came from. */
export interface SceneItem {
  endpoint: string;
  scene: {
    id: string | number;
    release_date?: string | null;
    [key: string]: unknown;
  };
  hasLocalPerformer?: boolean;
  /** owned | wanted | ignored | none, from the catalog read. */
  state?: string;
  [key: string]: unknown;
}

function viewFor(item: SceneItem) {
  const view = buildSceneCardView(
    item as unknown as Parameters<typeof buildSceneCardView>[0],
    {
      zoom: 0,
      showIgnored: false,
      ignored: false,
      owned: item.state === "owned",
      decision: kindOf(
        String(item.endpoint ?? ""),
        String(item.scene.id ?? "")
      ),
      ribbon: currentRibbonKinds(),
    }
  );
  return view;
}

export function DiscoverSceneCard({ item }: { item: SceneItem }): unknown {
  return (
    <SceneCardHost
      view={viewFor(item)}
      item={item}
      endpoint={item.endpoint}
      onOpen={(entry, element) => openModal(entry as SceneItem, element)}
    />
  );
}
