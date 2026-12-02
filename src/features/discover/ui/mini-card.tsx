/**
 * The discover performer card: Stash's native performer card with the page's
 * two extras — a badge over the portrait and the "newest / with X / N scenes"
 * line.
 *
 * The portrait is Stash's `performer-card` grid card (see
 * `native/PerformerCard.tsx`); the letter avatar is the image fallback for a
 * source performer without a picture.
 */
import { PerformerCard } from "@/native/PerformerCard";
import { PartnersPopoverButton } from "./partners-popover";
import { prefetchImages } from "@/lib/image-cache";
import { React } from "@/ui/react";
import { Tip } from "@/ui/tip";
import { useRowTrim } from "./row-trim";

export interface MiniCardOptions {
  name?: string;
  image?: string;
  /** The card's real destination, for a middle click or a modified click. */
  href?: string;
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

export function MiniPerfCard(props: MiniCardOptions): unknown {
  // Performer photos are not scene covers, so nothing else queues them for the
  // image cache: without this the source URL is requested from the box on every
  // visit. The queue deduplicates, and a relative path (a library performer's
  // Stash image) is left alone — only source URLs are cached.
  React.useEffect(() => {
    if (props.image?.startsWith("http")) prefetchImages([props.image]);
  }, [props.image]);
  return (
    <PerformerCard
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

/** A grid of performer cards; `rows` trims it to the configured height. */
export function MiniGrid(props: {
  rows?: number | null;
  cards: MiniCardOptions[];
  /** Native performer zoom level; omitted for the overview's module rows. */
  zoom?: number;
}): unknown {
  const trim = useRowTrim(props.rows);
  return (
    <div
      className={
        "sdl-dp-grid mini" + (props.zoom === undefined ? "" : " sdl-perf-grid")
      }
      data-zoom={props.zoom === undefined ? undefined : String(props.zoom)}
      ref={trim}
    >
      {props.cards.map((card, index) => (
        <MiniPerfCard
          key={card.stashId || `${card.name || "card"}:${index}`}
          {...card}
        />
      ))}
    </div>
  );
}
