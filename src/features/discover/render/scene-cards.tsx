/**
 * The Discover page's scene card, rendered with the shared native card.
 *
 * The card markup, the popovers and the overlays are the same ones the
 * performer tab renders (`@/ui/scene-card`); this module supplies what is
 * specific to the page: the library-performer marker and the click that opens
 * the scene modal. The grid around it is the shared one, so a list and an
 * overview module lay their cards out the same way.
 */
import { React } from "@/ui/react";
import { SceneCard } from "@/ui/scene-card";
import { boxWebBase } from "@/lib/box-url";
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
  [key: string]: unknown;
}

function viewFor(item: SceneItem) {
  const view = buildSceneCardView(
    item as unknown as Parameters<typeof buildSceneCardView>[0],
    {
      zoom: 0,
      sourceCount: 1,
      showIgnored: false,
      ignored: false,
      decision: kindOf(
        String(item.endpoint ?? ""),
        String(item.scene.id ?? "")
      ),
    }
  );
  return view;
}

export function DiscoverSceneCard({ item }: { item: SceneItem }): unknown {
  const cardRef = React.useRef<HTMLDivElement | null>(null);
  const scene = item.scene;

  function onOpen(): void {
    openModal(item, cardRef.current);
  }
  // The middle-click destination is the source's own scene page; a plain
  // click still opens the modal.
  const url =
    item.endpoint && scene.id !== undefined && scene.id !== null
      ? `${boxWebBase(item.endpoint)}/scenes/${encodeURIComponent(String(scene.id))}`
      : undefined;

  return (
    <SceneCard
      view={viewFor(item)}
      endpoint={item.endpoint}
      url={url}
      durationSeconds={Number((scene as { duration?: number }).duration) || 0}
      onClick={onOpen}
      elementRef={(element) => {
        cardRef.current = element;
        if (element) {
          (element as HTMLDivElement & { __sdlItem?: SceneItem }).__sdlItem =
            item;
        }
      }}
    />
  );
}
