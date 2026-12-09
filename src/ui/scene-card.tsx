/**
 * The scene card, shared by the performer tab and the Discover page.
 *
 * The markup is Stash's native SceneCard structure (see the pinned E2E spec):
 * `GridCard` + `SceneCardImage` + `StudioOverlay` + `TruncatedText` +
 * `HoverPopover`, all of them native components, so themes style it the same
 * way as the rest of Stash.
 *
 * The card is prop-driven: each page builds a `SceneCardView`
 * (`features/discover-tab/data/scene-card-view.ts`) and passes its own open handler.
 */
import { RIBBON_LABEL } from "@/config/card-ribbon";
import { lookupPerformers, type LocalPerformer } from "@/data/performer-links";
import { lookupStudios } from "@/data/studio-links";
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
import { useGridCardWidth } from "./card-width";
import { React } from "./react";
import { HoverPopover } from "@/native/components/Shared/HoverPopover";
import { PerformerTagRow } from "./performer-tag-row";
import {
  Badge,
  Button,
  ButtonGroup,
  Icon,
  faBox,
  faCalendarDays,
  faCloud,
  faEyeSlash,
  faFire,
  faRss,
  faStar,
  faTags,
  faUser,
} from "@/native/stash";
import { StudioOverlay } from "@/native/components/Shared/GridCard/StudioOverlay";
import { TruncatedText } from "@/native/components/Shared/TruncatedText";
import { Tip } from "@/ui/tip";
import { GridCard } from "@/native/components/Shared/GridCard/GridCard";
import { SceneCardImage } from "@/native/components/Scenes/SceneCardImage";
import { SceneCover } from "./scene-cover";

export interface SceneCardProps {
  view: SceneCardView;
  /** The source, for the popovers' box links. */
  endpoint?: string;
  /** The card's real destination, for a middle click or a modified click. */
  url?: string;
  /** Seconds, for the native duration overlay. */
  durationSeconds?: number;
  onClick?: () => void;
  elementRef?: (element: HTMLDivElement | null) => void;
  /** Native's fitted card width for the grid's zoom level. */
}

/**
 * The card's studio line: the studio's logo when it has one, else its name,
 * linking to the studio's page on this plugin.
 */
function StudioLine(props: {
  view: SceneCardView;
  endpoint?: string;
}): unknown {
  const boxId = props.view.studioId;
  // The library's own name wins, as it does for the card's performers, tags
  // and the detail modal: a studio renamed in Stash reads the way the reader
  // named it. A miss (or a failed lookup) keeps the source's name.
  const [localName, setLocalName] = React.useState("");
  React.useEffect(() => {
    if (!props.endpoint || !boxId) {
      setLocalName("");
      return;
    }
    let live = true;
    lookupStudios(props.endpoint, [boxId]).then((byId) => {
      if (live) setLocalName(byId.get(boxId)?.name || "");
    });
    return () => {
      live = false;
    };
  }, [props.endpoint, boxId]);
  if (!props.view.studio && !props.view.studioImage) return null;
  const image = localImage(props.view.studioImage) || props.view.studioImage;
  // The plugin's own studio page; the source's page is one pill away on it.
  const href = props.view.studioId
    ? appUrl(discoverStudioPath(props.view.studioId, props.endpoint))
    : "";
  return (
    <StudioOverlay
      name={localName || props.view.studio}
      image={image}
      href={href}
    />
  );
}

function CardPopovers(props: {
  view: SceneCardView;
  endpoint: string;
  /** "Preview", the mark on an unreleased scene's cover. */
  upcoming?: string | null;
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

  // An unreleased scene keeps its calendar mark even when it has no tags or
  // performers to put in the row; a ranked scene keeps its flame the same
  // way.
  if (
    !view.tags.length &&
    !view.performers.length &&
    !props.upcoming &&
    !view.trendRank &&
    !view.owned &&
    !view.decision
  ) {
    return null;
  }

  // One chip per local record. A scene can carry two box tags the library
  // merged into one tag; the chips would otherwise repeat the same name.
  // Cloud-only tags have no local id, so their box id is the identity.
  const seenTags = new Set<string>();
  const tags = view.tags
    .filter((tag) => {
      const local = localTags.get(tag.id);
      const key = local?.id ? `local:${local.id}` : `box:${tag.id || tag.name}`;
      if (seenTags.has(key)) return false;
      seenTags.add(key);
      return true;
    })
    .map((tag) => {
      const local = localTags.get(tag.id);
      // Always the plugin's own page; the box id is what it is keyed by.
      const href =
        tag.id && endpoint ? appUrl(discoverTagPath(tag.id, endpoint)) : "";
      return {
        key: tag.id || tag.name,
        name: local?.name || tag.name,
        href,
        local: Boolean(local),
        state: local?.state ?? null,
      };
    });

  const seenPerformers = new Set<string>();
  const performers = [...view.performers]
    .filter((performer) => {
      const local = localPerformers.get(performer.id);
      const key = local?.id
        ? `local:${local.id}`
        : `box:${performer.id || performer.name}`;
      if (seenPerformers.has(key)) return false;
      seenPerformers.add(key);
      return true;
    })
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
        state: local?.state ?? null,
      };
    });

  return (
    <>
      <hr />
      <ButtonGroup className="card-popovers">
        {tags.length ? (
          <HoverPopover
            className="tag-count"
            placement="bottom"
            content={
              <div className="sdl-pill-row">
                {tags.map((tag) => (
                  <Badge
                    key={tag.key}
                    className="tag-item tag-link"
                    variant="secondary"
                  >
                    {tag.href ? (
                      <a
                        className="sdl-tag-source-link"
                        href={tag.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={
                          tag.local
                            ? tag.state
                              ? t(
                                  tag.state === "subscribed"
                                    ? "sdl.subscription.subscribed"
                                    : "sdl.subscription.ignored"
                                )
                              : undefined
                            : t("sdl.general.notInLibrary")
                        }
                      >
                        {tag.local ? null : (
                          <Icon
                            className="sdl-tag-source-icon"
                            icon={faCloud}
                          />
                        )}
                        {tag.state ? (
                          <Icon
                            className="sdl-tag-source-icon"
                            icon={
                              tag.state === "subscribed" ? faRss : faEyeSlash
                            }
                          />
                        ) : null}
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
              <span>{tags.length}</span>
            </Button>
          </HoverPopover>
        ) : null}
        {performers.length ? (
          <HoverPopover
            className="performer-count"
            placement="bottom"
            content={
              <div>
                {performers.map((performer) => (
                  <PerformerTagRow key={performer.key} performer={performer} />
                ))}
              </div>
            }
          >
            <Button className="minimal">
              <Icon icon={faUser} />
              <span>{performers.length}</span>
            </Button>
          </HoverPopover>
        ) : null}
        {view.owned ? (
          // The library's own mark. It replaces the decision icons: a scene
          // already in the library is not waiting on a want/ignore.
          <div className="sdl-card-decision">
            <Tip label={t("sdl.filter.library.owned")} placement="bottom">
              <Button
                className="minimal"
                aria-label={t("sdl.filter.library.owned")}
              >
                <Icon icon={faBox} />
              </Button>
            </Tip>
          </div>
        ) : null}
        {view.trendRank ? (
          // The stored ranking's place, on every card the ranking holds —
          // not only on the trending list. Same quiet square as the marks.
          <div className="sdl-card-decision sdl-card-trend">
            <Tip
              label={t("sdl.scenes.card.popover.trendRank", {
                rank: view.trendRank,
                total: view.trendTotal ?? 0,
              })}
              placement="bottom"
            >
              <Button
                className="minimal"
                aria-label={t("sdl.scenes.card.popover.trendRank", {
                  rank: view.trendRank,
                  total: view.trendTotal ?? 0,
                })}
              >
                <Icon icon={faFire} />
              </Button>
            </Tip>
          </div>
        ) : null}
        {props.upcoming ? (
          // The decision marks' own shape: a quiet square beside the counts,
          // with a Tip the way every icon-only control draws one.
          <div className="sdl-card-decision">
            <Tip label={props.upcoming} placement="bottom">
              <Button className="minimal" aria-label={props.upcoming}>
                <Icon icon={faCalendarDays} />
              </Button>
            </Tip>
          </div>
        ) : null}
        {/*
          Wrapped like the count buttons: they sit inside a HoverPopover's
          div, so they are not direct `.btn` children of the group. A bare
          Button here *would* be one, and Bootstrap's
          `.btn-group > .btn { flex: 1 1 auto }` would then stretch it across
          the row and fling the glyph to the far edge. The wrapper keeps it at
          its natural size beside the counts, as native draws its row.
        */}
        {view.decision ? (
          <div className="sdl-card-decision">
            <Tip
              label={t(
                view.decision === "ignored"
                  ? "sdl.decision.ignored"
                  : "sdl.decision.wanted"
              )}
              placement="bottom"
            >
              <Button
                className="minimal"
                aria-label={t(
                  view.decision === "ignored"
                    ? "sdl.decision.ignored"
                    : "sdl.decision.wanted"
                )}
              >
                {/* The glyphs are the ones the toolbar and the dialog's footer
                    use: a star for "wanted", the struck eye for "ignored". */}
                <Icon
                  icon={view.decision === "ignored" ? faEyeSlash : faStar}
                />
              </Button>
            </Tip>
          </div>
        ) : null}
      </ButtonGroup>
    </>
  );
}

export function SceneCard(props: SceneCardProps): unknown {
  const view = props.view;
  const className = `scene-card zoom-${view.zoom} sdl-scene-card`;
  // A grid hands every card its fitted width; outside one (the dialog) the
  // card keeps the stylesheet's width.
  const gridWidth = useGridCardWidth();

  const upcomingMark = view.previewBadge
    ? t("sdl.scenes.card.popover.unreleased")
    : null;
  const ribbonKind = view.ribbonKind;
  // The ranking wears its number, the way the performers' rank ribbon does;
  // the other kinds wear their name.
  const ribbonText =
    ribbonKind === "rank"
      ? t("sdl.scenes.card.ribbon.trendingRank", { rank: view.trendRank ?? "" })
      : ribbonKind
        ? t(RIBBON_LABEL[ribbonKind])
        : "";

  return (
    <GridCard
      className={className}
      thumbnailSectionClassName="video-section"
      width={gridWidth}
      url={props.url || "#"}
      title={view.title}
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
          {ribbonKind ? (
            // Stash's corner ribbon, the shape its rating banner is drawn
            // with; the kind says the word and the colour.
            <div
              className={`rating-banner sdl-card-ribbon sdl-card-ribbon-${ribbonKind}`}
              data-sdl-ribbon={ribbonKind}
            >
              {ribbonText}
            </div>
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
      popovers={
        <CardPopovers
          view={view}
          endpoint={props.endpoint || ""}
          upcoming={upcomingMark}
        />
      }
      onClick={props.onClick}
      elementRef={props.elementRef}
    />
  );
}
