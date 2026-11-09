/**
 * The scene card, shared by the performer tab and the Discover page.
 *
 * The markup is Stash's native SceneCard structure (see the pinned E2E spec):
 * `GridCard` + `SceneCardImage` + `StudioOverlay` + `TruncatedText` +
 * `HoverPopover`, all of them native components, so themes style it the same
 * way as the rest of Stash.
 *
 * The card is prop-driven: each page builds a `SceneCardView`
 * (`features/tab/data/scene-card-view.ts`) and passes the behaviours that are
 * its own — selection in the tab, the countdown badge on
 * the Discover page.
 */
import { lookupPerformers, type LocalPerformer } from "@/data/performer-links";
import { lookupTags, type LocalTag } from "@/data/tag-links";
import {
  appUrl,
  discoverPerformerPath,
  discoverStudioPath,
  discoverTagPath,
} from "@/lib/url";
import { t } from "@/lib/i18n";
import { localImage } from "@/lib/image-cache";
import type { SceneCardView } from "./scene-card-view";
import { React } from "./react";
import { HoverPopover } from "@/native/HoverPopover";
import {
  Badge,
  Button,
  ButtonGroup,
  Icon,
  faCloud,
  faTags,
  faUser,
} from "@/native/stash";
import { StudioOverlay } from "@/native/StudioOverlay";
import { TruncatedText } from "@/native/TruncatedText";
import { GridCard } from "@/native/GridCard";
import { SceneCardImage } from "@/native/SceneCardImage";
import { SceneCover } from "./scene-cover";

export interface SceneCardProps {
  view: SceneCardView;
  /** The source, for the popovers' box links. */
  endpoint?: string;
  /** Seconds, for the native duration overlay. */
  durationSeconds?: number;
  selected?: boolean;
  /**
   * Countdown text shown in place of the preview pill. `undefined` leaves the
   * view's preview pill alone; `null` suppresses it (the Discover page's
   * "countdown" mode shows nothing for a scene that is not in the future).
   */
  countdown?: string | null;
  /** Marks a scene that features a performer in the local library. */
  inLib?: boolean;
  onSelectedChanged?: (selected: boolean, shiftKey: boolean) => void;
  onClick?: () => void;
  elementRef?: (element: HTMLDivElement | null) => void;
  /** Native's fitted card width for the grid's zoom level. */
  width?: number;
}

/**
 * The card's studio line: the studio's logo when it has one, else its name,
 * linking to the studio's page on this plugin.
 */
function StudioLine(props: {
  view: SceneCardView;
  endpoint?: string;
}): unknown {
  if (!props.view.studio && !props.view.studioImage) return null;
  const image = localImage(props.view.studioImage) || props.view.studioImage;
  // The plugin's own studio page; the source's page is one pill away on it.
  const href = props.view.studioId
    ? appUrl(discoverStudioPath(props.view.studioId, props.endpoint))
    : "";
  return <StudioOverlay name={props.view.studio} image={image} href={href} />;
}

function CardPopovers(props: {
  view: SceneCardView;
  endpoint: string;
}): unknown {
  const view = props.view;
  const endpoint = props.endpoint;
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
    // Always the plugin's own page; the box id is what it is keyed by.
    const href =
      tag.id && endpoint ? appUrl(discoverTagPath(tag.id, endpoint)) : "";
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
      // In the library: its own page. On a source only: the plugin's
      // performer page, not the box's website.
      const path =
        performer.id && endpoint
          ? discoverPerformerPath(performer.id, endpoint)
          : "";
      // The plugin's own page for both: a performer in the library keeps its
      // own page one pill away there.
      const href = path ? appUrl(path) : "";
      return {
        key: performer.id || performer.name,
        name: local?.name || performer.name,
        image: local?.image_path || performer.image,
        href,
        path,
        local: Boolean(local),
      };
    });

  return (
    <>
      <hr />
      <ButtonGroup className="card-popovers">
        {view.tags.length ? (
          <HoverPopover
            className="tag-count"
            placement="bottom"
            content={
              <div className="sdr-pill-row">
                {tags.map((tag) => (
                  <Badge
                    key={tag.key}
                    className="tag-item tag-link"
                    variant="secondary"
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
                  </Badge>
                ))}
              </div>
            }
          >
            <Button className="minimal">
              <Icon icon={faTags} />
              <span>{view.tags.length}</span>
            </Button>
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
                      <Badge
                        className="tag-item tag-link d-block"
                        variant="secondary"
                      >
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
                      </Badge>
                    ) : (
                      <Badge
                        className="tag-item tag-link d-block"
                        variant="secondary"
                      >
                        {performer.name}
                      </Badge>
                    )}
                  </div>
                ))}
              </div>
            }
          >
            <Button className="minimal">
              <Icon icon={faUser} />
              <span>{view.performers.length}</span>
            </Button>
          </HoverPopover>
        ) : null}
      </ButtonGroup>
    </>
  );
}

export function SceneCard(props: SceneCardProps): unknown {
  const view = props.view;
  const className =
    `scene-card zoom-${view.zoom} sdr-scene-card` +
    (props.selected ? " is-sel" : "");

  return (
    <GridCard
      className={className}
      width={props.width}
      thumbnailSectionClassName="video-section"
      url="#"
      title={view.title || t("card.untitled")}
      image={
        <SceneCardImage
          imageSlot={
            <SceneCover
              item={{ images: view.images.map((url) => ({ url })) }}
            />
          }
          duration={props.durationSeconds || 0}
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
          {props.countdown !== undefined ? (
            props.countdown ? (
              <span className="sdr-overlay-days">{props.countdown}</span>
            ) : null
          ) : view.previewBadge ? (
            <span className="sdr-overlay-preview">{t("card.preview")}</span>
          ) : null}
          {props.inLib ? (
            <span className="sdr-overlay-inlib" title={t("dp.card.knownTitle")}>
              {t("dp.card.known")}
            </span>
          ) : null}
          <StudioLine view={view} endpoint={props.endpoint} />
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
      popovers={<CardPopovers view={view} endpoint={props.endpoint || ""} />}
      selected={props.selected}
      onSelectedChanged={props.onSelectedChanged}
      onClick={props.onClick}
      elementRef={props.elementRef}
    />
  );
}
