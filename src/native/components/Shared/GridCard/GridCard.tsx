/**
 * Copied from Stash, ui/v2.5/src/components/Shared/GridCard/GridCard.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: the drag/move/resize layer, the selection checkbox, the
 * progress bar, the interactive heatmap and the move targets are left out
 * (the plugin does not reorder, select or scrub cards); the router Link is an
 * anchor; an `onClick` hook lets the plugin open its own modal instead of
 * navigating; `elementRef` lets the caller measure the card. The fitted
 * `width` arrives from the grid (`ui/card-width`, where the upstream width
 * helpers now live); a card outside a grid carries none. The structure itself —
 * Card > Controls + .video-section.thumbnail-section > link > image + overlays,
 * then .card-section > link > title + details, then popovers — is native.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
import { Card, React } from "../../../stash";
import { TruncatedText } from "../TruncatedText";

export interface GridCardProps {
  className?: string;
  linkClassName?: string;
  thumbnailSectionClassName?: string;
  url: string;
  title: unknown;
  /** Shown before the title, e.g. the performer's gender icon. */
  pretitleIcon?: unknown;
  image: unknown;
  /** The grid's fitted width for this card; absent outside a grid. */
  width?: number;
  details?: unknown;
  overlays?: unknown;
  popovers?: unknown;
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

export function GridCard(props: GridCardProps): unknown {
  return (
    <Card
      ref={props.elementRef}
      className={`${props.className ?? ""} grid-card`.trim()}
      style={props.width ? { width: `${props.width}px` } : undefined}
    >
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
