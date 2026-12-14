/**
 * The discover performer card: Stash's native performer card with the page's
 * two extras — a badge over the portrait and the "newest / with X / N scenes"
 * line.
 *
 * The portrait is Stash's `performer-card` grid card (see
 * `native/components/Performers/PerformerCard.tsx`); the letter avatar is the
 * image fallback for a source performer without a picture.
 */
import { PerformerCard as NativePerformerCard } from "@/native/components/Performers/PerformerCard";
import { PartnersPopoverButton } from "./partners-popover";
import { prefetchImages } from "@/lib/image-cache";
import { imageRef } from "@/data/image-ref";
import {
  CardWidthContext,
  PERFORMER_ZOOM_WIDTHS,
  useCardWidth,
  useContainerDimensions,
  useGridCardWidth,
} from "@/ui/cards/card-width";
import { React } from "@/ui/react";
import { Tip } from "@/ui/tip";

export interface PerformerCardOptions {
  name?: string;
  image?: string;
  /** The source the portrait belongs to, for the image cache. */
  endpoint?: string;
  /** The card's real destination, for a middle click or a modified click. */
  href?: string;
  /** The zoom level, worn as the native card's zoom class. */
  zoomIndex?: number;
  gender?: string | null;
  birthDate?: string | null;
  country?: string | null;
  stashId?: string;
  /** A plain line, or a composed node ("newest <date>"). */
  sub?: unknown;
  /** A short label for the line under the name. */
  badge?: string;
  /** What the badge is about, for the ribbon's colour. */
  badgeTone?: "new" | "co" | "rank";
  /** The performer's scene count, for the native count row. */
  sceneCount?: number;
  /** The local performer id, for the count row's filtered links. */
  localId?: string | null;
  /** Who this performer appeared with, for the card's count popover. */
  partners?: Array<{ name?: string; image?: string; href?: string }>;
  /** Status marks in the count row: not in the library, followed, ignored. */
  inLibrary?: boolean;
  state?: "subscribed" | "ignored" | null;
  /** The scene count is "new works": where it opens and what it says. */
  sceneCountUrl?: string | null;
  sceneCountTitle?: string;
  onOpen?: () => void;
}

export function PerformerCard(props: PerformerCardOptions): unknown {
  // Performer photos are not scene covers, so nothing else queues them for the
  // image cache: without this the source URL is requested from the box on every
  // visit. The queue deduplicates, and a relative path (a library performer's
  // Stash image) is left alone — only source URLs are cached.
  React.useEffect(() => {
    prefetchImages([
      imageRef("performer", props.endpoint, props.stashId, props.image),
    ]);
  }, [props.image, props.endpoint, props.stashId]);
  const cardWidth = useGridCardWidth();
  return (
    <NativePerformerCard
      cardWidth={cardWidth}
      zoomIndex={props.zoomIndex}
      performer={{
        name: props.name,
        image: props.image,
        gender: props.gender,
        birthDate: props.birthDate,
        country: props.country,
      }}
      url={props.href}
      badge={props.badge}
      badgeTone={props.badgeTone}
      sub={props.sub}
      sceneCount={props.sceneCount}
      localId={props.localId}
      sceneCountUrl={props.sceneCountUrl}
      sceneCountTitle={props.sceneCountTitle}
      partners={props.partners}
      renderPartners={(partners) => (
        <PartnersPopoverButton partners={partners} />
      )}
      // Every icon-only control on the card wears the same tooltip: the
      // plugin's Tip, drawn below the control so it never covers the
      // portrait (see the native card's header note).
      tip={(content, label) => (
        <Tip label={label} placement="bottom">
          {content}
        </Tip>
      )}
      inLibrary={props.inLibrary}
      state={props.state}
      onOpen={() => {
        props.onOpen?.();
      }}
    />
  );
}

/** A grid of performer cards, sized by the native width formula. */
export function PerformerGrid(props: {
  cards: PerformerCardOptions[];
  /** Native performer zoom level. */
  zoom?: number;
}): unknown {
  const [nodeRef, dimension] = useContainerDimensions();
  const zoom = props.zoom ?? 0;
  const width = useCardWidth(dimension.width, zoom, PERFORMER_ZOOM_WIDTHS);
  return (
    <div
      className="sdl-performer-grid row justify-content-center"
      data-zoom={String(zoom)}
      ref={nodeRef}
    >
      <CardWidthContext.Provider value={width}>
        {props.cards.map((card, index) => (
          <PerformerCard
            key={card.stashId || `${card.name || "card"}:${index}`}
            zoomIndex={props.zoom}
            {...card}
          />
        ))}
      </CardWidthContext.Provider>
    </div>
  );
}
