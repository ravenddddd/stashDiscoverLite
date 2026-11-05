/**
 * The scene card and the grid around it.
 *
 * The markup is Stash's native SceneCard structure (see the pinned E2E spec).
 * The cover is still the DOM builder (hosted in a slot) so the image fallback
 * keeps one implementation; the tag and performer popovers are the native
 * components.
 */
import { t } from "@/lib/i18n";
import {
  type CardEntry,
  type CardsView,
  getTabView,
  getTabViewHandlers,
  subscribeTabView,
} from "@/features/tab/state/tab-view";
import { React } from "@/ui/react";
import { HoverPopover } from "@/native/HoverPopover";
import { TagLink as NativeTagLink } from "@/native/TagLink";
import { Icon, faTags } from "@/native/stash";
import { StudioOverlay } from "@/native/StudioOverlay";
import { TruncatedText } from "@/native/TruncatedText";
import { GridCard } from "@/native/GridCard";
import { SceneCardImage } from "@/native/SceneCardImage";
import { PerformerPopoverButton } from "@/native/PerformerPopoverButton";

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
              <Icon icon={faTags} />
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
      getTabViewHandlers().renderCover?.(coverRef.current, entry.item);
    }
  }, [entry.key]);

  function onClick(): void {
    getTabViewHandlers().onCard?.(entry.item, cardRef.current);
  }

  return (
    <GridCard
      className={
        "scene-card zoom-" +
        view.zoom +
        " card sdr-scene-card" +
        (entry.selected ? " is-sel" : "")
      }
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
        getTabViewHandlers().onSelectedChanged?.(entry.item, selected, shiftKey)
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
  const state: CardsView = React.useSyncExternalStore(
    subscribeTabView,
    getTabView,
    getTabView
  ).cards;
  const gridRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (state.visible) getTabViewHandlers().afterLayout?.();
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
