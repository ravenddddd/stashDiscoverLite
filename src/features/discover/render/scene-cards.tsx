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
import { boxWebBase } from "@/lib/box-url";
import { useCardWidth, useContainerDimensions } from "@/native/GridCard";
import { buildSceneCardView } from "@/ui/scene-card-view";
import { openModal } from "@/features/modal/controller";
import { localDateStr } from "@/lib/dates";
import { kindOf } from "@/stores/decisions";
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
  // The countdown takes the preview pill's place (the old decorator removed
  // the pill before adding the badge).
  if (options.days) view.previewBadge = false;
  return view;
}

export function DiscoverSceneCard({
  item,
  options,
  width,
}: {
  item: SceneItem;
  options: GridOptions;
  width?: number;
}): unknown {
  const cardRef = React.useRef<HTMLDivElement | null>(null);
  const scene = item.scene;
  const countdown = options.days
    ? scene.release_date && scene.release_date > localDateStr(new Date())
      ? daysUntilText(scene.release_date)
      : null
    : undefined;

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
      view={viewFor(item, options)}
      width={width}
      endpoint={item.endpoint}
      url={url}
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
function cardsOf(
  items: SceneItem[],
  options: GridOptions,
  width?: number
): unknown[] {
  return items.map((item) => (
    <DiscoverSceneCard
      key={`${item.endpoint}:${String(item.scene?.id)}`}
      item={item}
      options={options}
      width={width}
    />
  ));
}

/** The whole grid as one component (the page's React tree renders this). */
export function SceneGrid(props: {
  items: SceneItem[];
  options?: GridOptions;
  className?: string;
  gridRef?: { current: HTMLDivElement | null };
  /** Native's zoom level for the card width (`SceneCardGrid.zoomWidths`). */
  zoomIndex?: number;
}): unknown {
  const [gridRef, containerWidth] = useContainerDimensions();
  const cardWidth = useCardWidth(containerWidth, props.zoomIndex, ZOOM_WIDTHS);
  return (
    <div
      className={`sdr-card-grid${props.className ? ` ${props.className}` : ""}`}
      data-zoom="0"
      ref={(element: HTMLDivElement | null) => {
        gridRef.current = element;
        if (props.gridRef) props.gridRef.current = element;
      }}
    >
      {cardsOf(props.items, props.options ?? {}, cardWidth)}
    </div>
  );
}

/** `SceneCardGrid.zoomWidths` from `components/Scenes/SceneCardGrid.tsx`. */
const ZOOM_WIDTHS = [280, 340, 480, 640];
