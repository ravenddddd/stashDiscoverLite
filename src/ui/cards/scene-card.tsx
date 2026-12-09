/**
 * The scene card, shared by the performer tab and the Discover page.
 *
 * The markup is Stash's native SceneCard structure (see the pinned E2E spec):
 * `GridCard` + `SceneCardImage` + `StudioOverlay` + `TruncatedText` +
 * `HoverPopover`, all of them native components, so themes style it the same
 * way as the rest of Stash.
 *
 * The card is prop-driven: each page builds a `SceneCardView`
 * (`ui/cards/scene-card-view.ts`) and passes its own open handler.
 */
import { RIBBON_LABEL } from "@/config/card-ribbon";
import { RIBBON_COLOR } from "@/config/ribbon-colors";
import { lookupStudios } from "@/data/studio-links";
import { appUrl, discoverStudioPath } from "@/lib/url";
import { t } from "@/lib/i18n";
import { localImage } from "@/lib/image-cache";
import type { SceneCardView } from "./scene-card-view";
import { CardPopovers } from "./card-popovers";
import { useGridCardWidth } from "./card-width";
import { React } from "../react";
import { StudioOverlay } from "@/native/components/Shared/GridCard/StudioOverlay";
import { TruncatedText } from "@/native/components/Shared/TruncatedText";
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
          imageSlot={<SceneCover url={view.images[0]} alt={view.title} />}
          duration={props.durationSeconds || 0}
        />
      }
      overlays={
        <>
          {ribbonKind ? (
            // Stash's corner ribbon, the shape its rating banner is drawn
            // with; the kind says the word, the colour map the paint.
            <div
              className="rating-banner sdl-card-ribbon"
              data-sdl-ribbon={ribbonKind}
              style={{ background: RIBBON_COLOR[ribbonKind] }}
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
