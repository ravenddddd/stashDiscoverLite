// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * Copied from Stash, ui/v2.5/src/components/Shared/GridCard/GridCard.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: the drag/move/resize layer is left out (the plugin does not
 * reorder cards); the router Link is an anchor; an `onClick` hook lets the
 * plugin open its own modal instead of navigating. The width fitting
 * (`calculateCardWidth`, `useContainerDimensions`, `useCardWidth`) is copied
 * with a local ResizeObserver instead of `@react-hook/resize-observer`, which
 * the plugin does not depend on. The structure itself —
 * Card > Controls + .video-section.thumbnail-section > link > image + overlays,
 * then .card-section > link > title + details, then popovers — is native.
 */
import { Card, FormControl, React } from "./stash";
import { TruncatedText } from "./TruncatedText";

export interface GridCardProps {
  className?: string;
  linkClassName?: string;
  thumbnailSectionClassName?: string;
  /** Native's fitted width for the zoom; inline, as Stash applies it. */
  width?: number;
  url: string;
  title: unknown;
  /** Shown before the title, e.g. the performer's gender icon. */
  pretitleIcon?: unknown;
  image: unknown;
  details?: unknown;
  overlays?: unknown;
  popovers?: unknown;
  selected?: boolean;
  onSelectedChanged?: (selected: boolean, shiftKey: boolean) => void;
  onClick?: () => void;
  elementRef?: (element: HTMLDivElement | null) => void;
}

function CardLink(props: {
  url: string;
  linkClassName?: string;
  onClick?: () => void;
  children: unknown;
}): unknown {
  return (
    <a
      href={props.url}
      className={props.linkClassName}
      onClick={(event: {
        preventDefault(): void;
        stopPropagation(): void;
        metaKey?: boolean;
        ctrlKey?: boolean;
        shiftKey?: boolean;
        altKey?: boolean;
      }) => {
        // A modified click is the browser's: it opens the real href in a new
        // tab or window, which is the point of giving the card one. A plain
        // click stays the plugin's in-page action.
        if (
          props.onClick &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.shiftKey &&
          !event.altKey
        ) {
          event.preventDefault();
          event.stopPropagation();
          props.onClick();
        }
      }}
    >
      {props.children}
    </a>
  );
}

/** `ScreenUtils.isMobile` from `utils/screen.ts`. */
function isMobile(): boolean {
  return window.matchMedia("only screen and (max-width: 576px)").matches;
}

/** `calculateCardWidth` from `Shared/GridCard/GridCard.tsx`. */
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

/** `useContainerDimensions`, measured with a plain ResizeObserver. */
export function useContainerDimensions<
  T extends HTMLElement = HTMLDivElement,
>(): [{ current: T | null }, number] {
  const target = React.useRef<T | null>(null);
  const [width, setWidth] = React.useState(0);
  React.useLayoutEffect(() => {
    const element = target.current;
    if (!element) return undefined;
    const measure = () => setWidth(element.getBoundingClientRect().width);
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [target, width];
}

/** `useCardWidth` from `Shared/GridCard/GridCard.tsx`. */
export function useCardWidth(
  containerWidth: number,
  zoomIndex: number | undefined,
  zoomWidths: number[]
): number | undefined {
  return React.useMemo(() => {
    if (isMobile()) return undefined;
    if (
      zoomIndex === undefined ||
      zoomIndex < 0 ||
      zoomIndex >= zoomWidths.length
    ) {
      return undefined;
    }
    const preferred = zoomWidths[zoomIndex] as number;
    if (!containerWidth) return preferred;
    return calculateCardWidth(containerWidth, preferred);
  }, [containerWidth, zoomIndex, zoomWidths]);
}

export function GridCard(props: GridCardProps): unknown {
  return (
    <Card
      ref={props.elementRef}
      className={`${props.className ?? ""} grid-card`.trim()}
      style={
        props.width && !isMobile() ? { width: `${props.width}px` } : undefined
      }
    >
      {props.onSelectedChanged ? (
        <div className="card-controls">
          <FormControl
            type="checkbox"
            className="card-check mousetrap"
            checked={!!props.selected}
            onChange={(event: {
              currentTarget: { checked: boolean };
              shiftKey: boolean;
            }) =>
              props.onSelectedChanged?.(
                event.currentTarget.checked,
                event.shiftKey
              )
            }
            onClick={(event: { stopPropagation(): void }) =>
              event.stopPropagation()
            }
          />
        </div>
      ) : null}
      <div
        className={`${props.thumbnailSectionClassName ?? ""} thumbnail-section`.trim()}
      >
        <CardLink
          url={props.url}
          linkClassName={props.linkClassName}
          onClick={props.onClick}
        >
          {props.image}
        </CardLink>
        {props.overlays}
      </div>
      <div className="card-section">
        <CardLink url={props.url} onClick={props.onClick}>
          <h5 className="card-section-title flex-aligned">
            {props.pretitleIcon}
            <TruncatedText text={props.title} lineCount={2} />
          </h5>
        </CardLink>
        {props.details}
      </div>
      {props.popovers}
    </Card>
  );
}
