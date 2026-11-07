/**
 * The discover performer card: Stash's native performer card with the page's
 * three extras — a badge over the portrait, the "newest / with X / N scenes"
 * line, and a followed heart.
 *
 * The portrait is Stash's `performer-card` grid card (see
 * `native/PerformerCard.tsx`); the letter avatar is the image fallback for a
 * source performer without a picture.
 */
import { PerformerCard } from "@/native/PerformerCard";
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
import { React } from "@/ui/react";
import { useRowTrim } from "./row-trim";

export interface MiniCardOptions {
  name?: string;
  image?: string;
  gender?: string | null;
  birthDate?: string | null;
  country?: string | null;
  stashId?: string;
  /** A plain line, or a composed node ("newest <date>"). */
  sub?: unknown;
  /** A short label for the line under the name. */
  badge?: string;
  heart?: boolean;
  /** The performer's scene and image counts, for the native count row. */
  sceneCount?: number;
  imageCount?: number;
  /** The local performer id, for the count row's filtered links. */
  localId?: string | null;
  onOpen?: () => void;
}

export function MiniPerfCard(props: MiniCardOptions): unknown {
  return (
    <PerformerCard
      performer={{
        name: props.name,
        image: props.image,
        gender: props.gender,
        birthDate: props.birthDate,
        country: props.country,
      }}
      badge={props.badge}
      sub={props.sub}
      followed={!!props.heart}
      sceneCount={props.sceneCount}
      imageCount={props.imageCount}
      localId={props.localId}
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
}): unknown {
  const trim = useRowTrim(props.rows);
  return (
    <div className="sdr-dp-grid mini" ref={trim}>
      {props.cards.map((card, index) => (
        <MiniPerfCard
          key={card.stashId || `${card.name || "card"}:${index}`}
          {...card}
        />
      ))}
    </div>
  );
}
