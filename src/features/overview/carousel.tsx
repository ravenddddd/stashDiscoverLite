// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The overview's card carousel: Stash's front-page recommendation row.
 *
 * The slider is Stash's own slick instance (the library it exposes to plugins),
 * driven by the settings the native front page uses: five cards at a desktop
 * width, one fewer at each breakpoint, arrows and dots for a mouse, swipe
 * only on a touch screen. The cards are the plugin's own — scene cards for the
 * scene modules, performer minis for the performer ones.
 */
import { slickSlider, SlickSlider } from "@/native/stash";
import { React } from "@/ui/react";
import { MiniPerfCard, type MiniCardOptions } from "@/ui/mini-card";

/** Whether this screen points with a finger, the way native decides it. */
export function isTouchDevice(): boolean {
  return "ontouchstart" in window || (navigator.maxTouchPoints ?? 0) > 0;
}

function slidesToScroll(
  cardCount: number,
  preferred: number,
  isTouch: boolean
): number {
  if (isTouch) return 1;
  if (cardCount > preferred) return preferred;
  return cardCount;
}

/**
 * The native front page's slick settings, ported: five / four / three / two /
 * one cards per page by window width, arrows and dots only for a fine pointer.
 */
export function slickSettings(
  cardCount: number,
  isTouch: boolean
): Record<string, unknown> {
  return {
    dots: !isTouch,
    arrows: !isTouch,
    infinite: !isTouch && cardCount > 5,
    speed: 300,
    variableWidth: true,
    swipeToSlide: true,
    slidesToShow: cardCount > 5 ? 5 : cardCount,
    slidesToScroll: slidesToScroll(cardCount, 5, isTouch),
    responsive: [
      {
        breakpoint: 1909,
        settings: {
          infinite: !isTouch && cardCount > 4,
          slidesToShow: cardCount > 4 ? 4 : cardCount,
          slidesToScroll: slidesToScroll(cardCount, 4, isTouch),
        },
      },
      {
        breakpoint: 1542,
        settings: {
          infinite: !isTouch && cardCount > 3,
          slidesToShow: cardCount > 3 ? 3 : cardCount,
          slidesToScroll: slidesToScroll(cardCount, 3, isTouch),
        },
      },
      {
        breakpoint: 1170,
        settings: {
          infinite: !isTouch && cardCount > 2,
          slidesToShow: cardCount > 2 ? 2 : cardCount,
          slidesToScroll: slidesToScroll(cardCount, 2, isTouch),
        },
      },
      {
        breakpoint: 801,
        settings: {
          infinite: !isTouch && cardCount > 1,
          slidesToShow: 1,
          slidesToScroll: 1,
          dots: cardCount < 6,
        },
      },
    ],
  };
}

/** One window's cards, in the native front page's slider. */
export function CardCarousel(props: {
  count: number;
  children?: unknown;
}): unknown {
  // A Stash that predates the exposed slider (or a test DOM) gets the cards
  // in a plain row: the module still answers, just without the paging.
  if (!slickSlider()) {
    return <div className="sdl-dp-carousel">{props.children}</div>;
  }
  return (
    <div className="sdl-dp-carousel">
      <SlickSlider {...slickSettings(props.count, isTouchDevice())}>
        {props.children}
      </SlickSlider>
    </div>
  );
}

/** The performer modules' cards, which are not scene cards. */
export function PerformerCarousel(props: {
  cards: MiniCardOptions[];
}): unknown {
  return (
    <CardCarousel count={props.cards.length}>
      {props.cards.map((card, index) => (
        <MiniPerfCard
          key={card.stashId || `${card.name || "card"}:${index}`}
          zoomIndex={1}
          {...card}
        />
      ))}
    </CardCarousel>
  );
}
