/**
 * The scene card and the grid around it.
 *
 * The markup is Stash's native SceneCard structure (see the pinned E2E spec).
 * The cover and the tag/performer hover popovers are still DOM builders and are
 * hosted in slots, so the image fallback and the popover behaviour keep their
 * single implementation.
 */
import { t } from "../../../lib/i18n";
import {
  type CardEntry,
  getTabCards,
  getTabCardsHandlers,
  subscribeTabCards,
  type TabCardsState,
} from "../state/tab-cards";
import { React, getReactDOMClient, hasReact } from "../../../ui/react";
import { HoverPopover } from "./hover-popover";
import { TagLink as NativeTagLink } from "../../../native/TagLink";
import { Icon } from "../../../ui/icons";
import { StudioOverlay } from "../../../native/StudioOverlay";
import { TruncatedText } from "../../../native/TruncatedText";
import { GridCard } from "../../../native/GridCard";
import { SceneCardImage } from "../../../native/SceneCardImage";
import { PerformerPopoverButton } from "../../../native/PerformerPopoverButton";

function CardPopovers({ entry }: { entry: CardEntry }): unknown {
  const view = entry.view;
  if (!view.tags.length && !view.performers.length) return null;

  return (
    <>
      <hr />
      <div role="group" className="card-popovers btn-group">
        {view.tags.length ? (
          <HoverPopover
            className="tag-count"
            placement="bottom"
            content={
              <div>
                {view.tags.map((tag) => (
                  <NativeTagLink key={tag.id || tag.name} tag={tag} />
                ))}
              </div>
            }
          >
            <button type="button" className="minimal btn btn-primary">
              <Icon name="faTag" />
              <span>{view.tags.length}</span>
            </button>
          </HoverPopover>
        ) : null}
        {view.performers.length ? (
          <PerformerPopoverButton
            performers={view.performers.map((performer) => ({
              id: performer.id,
              name: performer.name,
              image_path: performer.image,
            }))}
          />
        ) : null}
      </div>
    </>
  );
}

function SceneCard({ entry }: { entry: CardEntry }): unknown {
  const view = entry.view;
  const cardRef = React.useRef<HTMLDivElement | null>(null);
  const coverRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (coverRef.current) {
      getTabCardsHandlers().renderCover?.(coverRef.current, entry.item);
    }
  }, [entry.key]);

  function onClick(): void {
    getTabCardsHandlers().onCard?.(entry.item, cardRef.current);
  }

  return (
    <GridCard
      className={`scene-card zoom-${view.zoom} card sdr-scene-card`}
      thumbnailSectionClassName="video-section"
      url="#"
      title={view.title || t("card.untitled")}
      image={
        <SceneCardImage
          imageSlot={<div ref={coverRef} />}
          duration={
            Number(
              (entry.item as { scene?: { duration?: number } })?.scene?.duration
            ) || 0
          }
        />
      }
      overlays={
        <>
          {view.boxBadge ? (
            <span className="sdr-overlay-box">{view.boxBadge}</span>
          ) : null}
          {view.ignoredBadge ? (
            <span className="sdr-overlay-ignored">{t("card.ignored")}</span>
          ) : null}
          {view.previewBadge ? (
            <span className="sdr-overlay-preview">{t("card.preview")}</span>
          ) : null}
          <StudioOverlay
            studio={
              view.studio ? { id: view.studioId, name: view.studio } : null
            }
          />
        </>
      }
      details={
        <div className="scene-card__details">
          {view.date ? (
            <span className="scene-card__date">{view.date}</span>
          ) : null}
          {view.details ? (
            <TruncatedText
              className="scene-card__description"
              text={view.details}
              lineCount={3}
            />
          ) : null}
        </div>
      }
      popovers={<CardPopovers entry={entry} />}
      selected={entry.selected}
      onSelectedChanged={(selected, shiftKey) =>
        getTabCardsHandlers().onSelectedChanged?.(
          entry.item,
          selected,
          shiftKey
        )
      }
      onClick={onClick}
      elementRef={(element) => {
        cardRef.current = element;
        if (element) {
          (element as HTMLDivElement & { __sdrItem?: unknown }).__sdrItem =
            entry.item;
        }
      }}
    />
  );
}

export function SceneGrid(): unknown {
  const state: TabCardsState = React.useSyncExternalStore(
    subscribeTabCards,
    getTabCards,
    getTabCards
  );
  const gridRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (state.visible) getTabCardsHandlers().afterLayout?.();
  }, [state.revision, state.visible]);

  if (!state.visible) return null;

  return (
    <div className="sdr-card-grid" data-zoom={String(state.zoom)} ref={gridRef}>
      {state.cards.map((entry) => (
        <SceneCard key={entry.key} entry={entry} />
      ))}
    </div>
  );
}

interface Root {
  render(node: unknown): void;
  unmount(): void;
}

let root: Root | null = null;

export function mountTabCards(container: Element): void {
  unmountTabCards();
  const client = getReactDOMClient();
  if (!client || !hasReact()) return;
  root = client.createRoot(container);
  root.render(React.createElement(SceneGrid, null));
}

export function unmountTabCards(): void {
  if (!root) return;
  root.unmount();
  root = null;
}
