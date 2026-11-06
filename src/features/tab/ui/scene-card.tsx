/**
 * The scene card and the grid around it.
 *
 * The markup is Stash's native SceneCard structure (see the pinned E2E spec).
 * The cover is still the DOM builder (hosted in a slot) so the image fallback
 * keeps one implementation; the tag and performer popovers are the native
 * components.
 */
import { lookupPerformers, type LocalPerformer } from "@/data/performer-links";
import { lookupTags, type LocalTag } from "@/data/tag-links";
import { boxWebBase } from "@/lib/box-url";
import { t } from "@/lib/i18n";
import { localImage } from "@/lib/image-cache";
import { appUrl } from "@/lib/url";
import {
  type CardEntry,
  type CardsView,
  getTabView,
  getTabViewHandlers,
  subscribeTabView,
} from "@/features/tab/state/tab-view";
import { React } from "@/ui/react";
import { HoverPopover } from "@/native/HoverPopover";
import { Icon, faCloud, faTags, faUser } from "@/native/stash";
import { StudioOverlay } from "@/native/StudioOverlay";
import { TruncatedText } from "@/native/TruncatedText";
import { GridCard } from "@/native/GridCard";
import { SceneCardImage } from "@/native/SceneCardImage";
import { SceneCover } from "./scene-cover";

function CardPopovers({ entry }: { entry: CardEntry }): unknown {
  const view = entry.view;
  const endpoint = String(
    (entry.item as { endpoint?: string } | null)?.endpoint ?? ""
  );
  const performerKey = view.performers
    .map((performer) => performer.id)
    .join(",");
  const tagKey = view.tags.map((tag) => tag.id).join(",");
  const [localPerformers, setLocalPerformers] = React.useState<
    Map<string, LocalPerformer>
  >(new Map());
  const [localTags, setLocalTags] = React.useState<Map<string, LocalTag>>(
    new Map()
  );

  React.useEffect(() => {
    const ids = view.performers
      .map((performer) => performer.id)
      .filter(Boolean);
    if (!endpoint || !ids.length) return;
    let live = true;
    lookupPerformers(endpoint, ids).then((byId) => {
      if (live) setLocalPerformers(byId);
    });
    return () => {
      live = false;
    };
  }, [endpoint, performerKey]);

  React.useEffect(() => {
    const ids = view.tags.map((tag) => tag.id).filter(Boolean);
    if (!endpoint || !ids.length) return;
    let live = true;
    lookupTags(endpoint, ids).then((byId) => {
      if (live) setLocalTags(byId);
    });
    return () => {
      live = false;
    };
  }, [endpoint, tagKey]);

  if (!view.tags.length && !view.performers.length) return null;

  const tags = view.tags.map((tag) => {
    const local = localTags.get(tag.id);
    const href = local
      ? appUrl(`/tags/${local.id}`)
      : tag.id && endpoint
        ? `${boxWebBase(endpoint)}/tags/${tag.id}`
        : "";
    return {
      key: tag.id || tag.name,
      name: local?.name || tag.name,
      href,
      local: Boolean(local),
    };
  });

  const performers = [...view.performers]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((performer) => {
      const local = localPerformers.get(performer.id);
      const href = local
        ? appUrl(`/performers/${local.id}`)
        : performer.id && endpoint
          ? `${boxWebBase(endpoint)}/performers/${performer.id}`
          : "";
      return {
        key: performer.id || performer.name,
        name: local?.name || performer.name,
        image: local?.image_path || performer.image,
        href,
        local: Boolean(local),
      };
    });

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
                {tags.map((tag) => (
                  <span
                    key={tag.key}
                    className="tag-item tag-link badge badge-secondary"
                  >
                    {tag.href ? (
                      <a
                        className="sdr-tag-source-link"
                        href={tag.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={tag.local ? undefined : t("detail.notInLibrary")}
                      >
                        {tag.local ? null : (
                          <Icon
                            className="sdr-tag-source-icon"
                            icon={faCloud}
                          />
                        )}
                        {tag.name}
                      </a>
                    ) : (
                      <span>{tag.name}</span>
                    )}
                  </span>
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
          <HoverPopover
            className="performer-count"
            placement="bottom"
            content={
              <div>
                {performers.map((performer) => (
                  <div
                    key={performer.key}
                    className="performer-tag-container row"
                  >
                    {performer.image ? (
                      performer.href ? (
                        <a
                          className="performer-tag col m-auto zoom-2"
                          href={performer.href}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <img
                            className="image-thumbnail"
                            alt={performer.name}
                            src={localImage(performer.image) || performer.image}
                          />
                        </a>
                      ) : (
                        <span className="performer-tag col m-auto zoom-2">
                          <img
                            className="image-thumbnail"
                            alt={performer.name}
                            src={localImage(performer.image) || performer.image}
                          />
                        </span>
                      )
                    ) : null}
                    {performer.href ? (
                      <span className="tag-item tag-link d-block badge badge-secondary">
                        <a
                          className="sdr-tag-source-link"
                          href={performer.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={
                            performer.local
                              ? undefined
                              : t("detail.notInLibrary")
                          }
                        >
                          {performer.local ? null : (
                            <Icon
                              className="sdr-tag-source-icon"
                              icon={faCloud}
                            />
                          )}
                          {performer.name}
                        </a>
                      </span>
                    ) : (
                      <span className="tag-item tag-link d-block badge badge-secondary">
                        {performer.name}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            }
          >
            <button type="button" className="minimal btn btn-primary">
              <Icon icon={faUser} />
              <span>{view.performers.length}</span>
            </button>
          </HoverPopover>
        ) : null}
      </div>
    </>
  );
}

function SceneCard({ entry }: { entry: CardEntry }): unknown {
  const view = entry.view;
  const cardRef = React.useRef<HTMLDivElement | null>(null);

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
          imageSlot={<SceneCover item={entry.item} />}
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
