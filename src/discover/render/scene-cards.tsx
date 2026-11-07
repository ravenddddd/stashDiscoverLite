/**
 * The Discover page's scene grid, rendered with the shared native card.
 *
 * The card markup, the popovers and the overlays are the same ones the
 * performer tab renders (`@/ui/scene-card`); this module supplies what is
 * specific to the page: the countdown badge, the library-performer marker and
 * the click that opens the scene modal.
 */
import { React } from "@/ui/react";
import { SceneCard } from "@/ui/scene-card";
import { buildSceneCardView } from "@/ui/scene-card-view";
import { openSceneModal } from "../bridge";
import { localDateStr } from "@/lib/dates";
import { daysUntilText } from "../ui/dom";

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

export interface GridOptions {
  /** Show the countdown badge instead of the preview pill. */
  days?: boolean;
  /** Mark scenes whose performer is in the library. */
  inlib?: boolean;
}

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
  const countdown = options.days
    ? scene.release_date && scene.release_date > localDateStr(new Date())
      ? daysUntilText(scene.release_date)
      : null
    : undefined;

  function onOpen(): void {
    openSceneModal(item, cardRef.current);
  }

  return (
    <SceneCard
      view={viewFor(item, options)}
      endpoint={item.endpoint}
      durationSeconds={Number((scene as { duration?: number }).duration) || 0}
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

/** The cards, without their grid element (the vanilla views supply one). */
function cardsOf(items: SceneItem[], options: GridOptions): unknown[] {
  return items.map((item) => (
    <DiscoverSceneCard
      key={`${item.endpoint}:${String(item.scene?.id)}`}
      item={item}
      options={options}
    />
  ));
}

/** The whole grid as one component (the page's React tree renders this). */
export function SceneGrid(props: {
  items: SceneItem[];
  options?: GridOptions;
  className?: string;
  gridRef?: { current: HTMLDivElement | null };
}): unknown {
  return (
    <div
      className={`sdr-card-grid${props.className ? ` ${props.className}` : ""}`}
      data-zoom="0"
      ref={props.gridRef}
    >
      {cardsOf(props.items, props.options ?? {})}
    </div>
  );
}
