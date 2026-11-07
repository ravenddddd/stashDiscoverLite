/**
 * The Discover page's scene grid, rendered with the shared native card.
 *
 * The card markup, the popovers and the overlays are the same ones the
 * performer tab renders (`@/ui/scene-card`); this module supplies what is
 * specific to the page: the countdown badge, the library-performer marker, the
 * unread border and the click that opens the scene modal.
 */
import { React } from "@/ui/react";
import { SceneCard } from "@/ui/scene-card";
import { buildSceneCardView } from "@/ui/scene-card-view";
import { openSceneModal } from "../bridge";
import { pageActions } from "../context";
import { emitUnread, readIs, readMark } from "../stores";
import { isPreviewScene, notifyPreviewScenes, pageState } from "../state";
import { localDateStr } from "@/lib/dates";
import { daysUntilText } from "../ui/dom";
import { mountReact } from "./react-roots";
import type { GridOptions, SceneItem } from "./scene-grid";

function viewFor(item: SceneItem, options: GridOptions) {
  const view = buildSceneCardView(
    item as unknown as Parameters<typeof buildSceneCardView>[0],
    { zoom: 0, sourceCount: 1, showIgnored: false, ignored: false }
  );
  // The countdown takes the preview pill's place (the old decorator removed
  // the pill before adding the badge).
  if (options.days) view.previewBadge = false;
  return view;
}

function DiscoverSceneCard({
  item,
  options,
}: {
  item: SceneItem;
  options: GridOptions;
}): unknown {
  const cardRef = React.useRef<HTMLDivElement | null>(null);
  const scene = item.scene;
  const unread =
    !!options.unread &&
    !readIs(item.endpoint, scene.id) &&
    (notifyPreviewScenes() || !isPreviewScene(scene));
  const countdown = options.days
    ? scene.release_date && scene.release_date > localDateStr(new Date())
      ? daysUntilText(scene.release_date)
      : null
    : undefined;

  function onOpen(): void {
    openSceneModal(item, cardRef.current);
    if (!options.unread) return;
    readMark(item.endpoint, scene.id);
    cardRef.current?.classList.remove("sdr-card-new");
    emitUnread();
    // The follow view's group header carries a count that is not on the card,
    // so it rebuilds; a drill page would lose its scroll position, so there
    // only the border comes off.
    if (pageState.view === "follow") pageActions().render();
  }

  return (
    <SceneCard
      view={viewFor(item, options)}
      endpoint={item.endpoint}
      durationSeconds={Number((scene as { duration?: number }).duration) || 0}
      unread={unread}
      countdown={countdown}
      inLib={!!options.inlib && !!item.hasLocalPerformer}
      onClick={onOpen}
      elementRef={(element) => {
        cardRef.current = element;
        if (element) {
          (element as HTMLDivElement & { __sdrItem?: SceneItem }).__sdrItem =
            item;
        }
      }}
    />
  );
}

/** Mounts `items` into `container`; the caller owns the root's disposal. */
export function mountSceneGrid(
  container: HTMLElement,
  items: SceneItem[],
  options: GridOptions
): void {
  mountReact(
    container,
    items.map((item) => (
      <DiscoverSceneCard
        key={`${item.endpoint}:${String(item.scene?.id)}`}
        item={item}
        options={options}
      />
    ))
  );
}
