/**
 * The card width every grid uses: native Stash's own math, as a hook.
 *
 * Native sizes a card from its container and the list's zoom level — the
 * preferred width of that level decides how many columns fit, the cards then
 * share the usable width evenly. The formulas and tables below are the native
 * ones (`calculateCardWidth`, `useCardWidth`, `useContainerDimensions`), so a
 * grid here and the same grid in Stash lay out the same way.
 *
 * The width reaches a card through `CardWidthContext`: a card inside a grid
 * applies it inline, and a card outside one (the scene dialog, the overview's
 * carousel) carries no inline width and lets its container decide.
 */
import { React, type ContextLike } from "../react";

/** Native `SceneCardGrid`'s preferred widths, one per zoom level. */
export const SCENE_ZOOM_WIDTHS = [280, 340, 480, 640];

/** Native `PerformerCardGrid`'s preferred widths, one per zoom level. */
export const PERFORMER_ZOOM_WIDTHS = [240, 300, 375, 470];

/** Native `ScreenUtils.isMobile`: a narrow screen lets CSS size the card. */
export function isMobileScreen(): boolean {
  try {
    return Boolean(
      window.matchMedia?.("only screen and (max-width: 576px)")?.matches
    );
  } catch {
    return false;
  }
}

/** Native's fitted width: columns that fit, then an even share of them. */
export function calculateCardWidth(
  containerWidth: number,
  preferredWidth: number
): number {
  const containerPadding = 30;
  const cardMargin = 10;
  const maxUsableWidth = containerWidth - containerPadding;
  const maxElementsOnRow = Math.ceil(maxUsableWidth / preferredWidth);
  return maxUsableWidth / maxElementsOnRow - cardMargin;
}

/**
 * Native's `useCardWidth`: the width for a card at `zoomIndex`, or undefined
 * when the card should take the stylesheet's width (a phone, or a zoom level
 * the table does not have).
 */
export function useCardWidth(
  containerWidth: number,
  zoomIndex: number,
  zoomWidths: readonly number[]
): number | undefined {
  return React.useMemo(() => {
    if (isMobileScreen()) return undefined;
    if (
      zoomIndex === undefined ||
      zoomIndex < 0 ||
      zoomIndex >= zoomWidths.length
    ) {
      return undefined;
    }
    // Before the first measurement the preferred width answers, as it does
    // natively; the observer corrects it a frame later.
    if (!containerWidth) return zoomWidths[zoomIndex];
    return calculateCardWidth(containerWidth, zoomWidths[zoomIndex] as number);
  }, [containerWidth, zoomIndex, zoomWidths]);
}

/**
 * Native's `useContainerDimensions`: the grid's own width, re-read when the
 * element resizes. A difference under `sensitivityThreshold` is ignored, which
 * is what stops a scrollbar appearing and disappearing from looping the
 * layout; a debounce coalesces the burst a window drag produces.
 */
export function useContainerDimensions(
  sensitivityThreshold = 20
): readonly [{ current: HTMLDivElement | null }, { width: number }] {
  const ref = React.useRef<HTMLDivElement | null>(null);
  const [dimension, setDimension] = React.useState({ width: 0 });
  React.useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const apply = (width: number): void => {
      setDimension((previous) =>
        Math.abs(previous.width - width) > sensitivityThreshold
          ? { width }
          : previous
      );
    };
    const measure = (): void => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => apply(element.clientWidth), 50);
    };
    if (typeof ResizeObserver === "undefined") {
      // A test DOM has no observer; one read gives the grid a width.
      measure();
      return () => {
        if (timer) clearTimeout(timer);
      };
    }
    const observer = new ResizeObserver(() => measure());
    observer.observe(element);
    measure();
    return () => {
      if (timer) clearTimeout(timer);
      observer.disconnect();
    };
  }, [sensitivityThreshold]);
  return [ref, dimension] as const;
}

/** The width a grid hands its cards; undefined outside a grid. */
export const CardWidthContext: ContextLike<number | undefined> =
  React.createContext<number | undefined>(undefined);

export function useGridCardWidth(): number | undefined {
  return React.useContext(CardWidthContext);
}
