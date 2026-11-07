/**
 * The small performer card the overview and the follow view both use: an
 * avatar with the followed heart, a name and a subtitle, and an optional badge.
 *
 * It also carries the performer's selection item, so a mixed selection in the
 * overview shares one set with the scene cards.
 */
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import { cacheImage } from "../bridge";
import { icons as I, letterAvatar } from "./dom";
import { StaticMarkup } from "./raw";
import { useRowTrim } from "./row-trim";

export interface MiniCardOptions {
  name?: string;
  image?: string;
  stashId?: string;
  endpoint?: string;
  aliases?: string[];
  localId?: string | null;
  sub?: string;
  badge?: string;
  badgeKind?: string;
  badgeTitle?: string;
  heart?: boolean;
  onClick?: (event: Event, card: HTMLElement) => void;
}

/**
 * The avatar image, resolved through the main bundle's image cache: it swaps
 * the URL for a cached file when it has one and falls back to the letter
 * avatar when the box has no picture.
 */
function MiniAvatar(props: { name?: string; image?: string }): unknown {
  const ref = React.useRef<HTMLImageElement | null>(null);
  React.useLayoutEffect(() => {
    if (ref.current) {
      cacheImage(ref.current, props.image || "", letterAvatar(props.name));
    }
  }, [props.image, props.name]);
  return <img ref={ref} loading="lazy" alt={props.name || ""} />;
}

/** The small performer card, as a component. */
export function MiniPerfCard(props: MiniCardOptions): unknown {
  return (
    <div
      className={`sdr-dp-mini${props.heart ? " is-followed" : ""}`}
      onClick={
        props.onClick
          ? (event: Event) =>
              props.onClick?.(event, event.currentTarget as HTMLElement)
          : undefined
      }
    >
      <div className="sdr-dp-mini-ava">
        <MiniAvatar name={props.name} image={props.image} />
        {props.heart ? (
          <span className="sdr-mini-heart">
            <StaticMarkup html={I.heartFill} />
          </span>
        ) : null}
      </div>
      <div style={{ minWidth: "0" }}>
        <div className="sdr-dp-mini-name">
          {props.name || t("dp.overview.unknown")}
        </div>
        {props.sub ? (
          <div className="sdr-dp-mini-sub">
            <StaticMarkup html={props.sub} />
          </div>
        ) : null}
      </div>
      {props.badge ? (
        <span
          className={`sdr-dp-mini-badge${
            props.badgeKind ? ` ${props.badgeKind}` : ""
          }`}
          title={props.badgeTitle}
        >
          {props.badge}
        </span>
      ) : null}
    </div>
  );
}

/** A grid of mini cards; `rows` trims it to the configured height. */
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
