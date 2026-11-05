/**
 * The scene modal's image carousel.
 *
 * The hero loads only the current image (a background-image set per view), the
 * arrows and a horizontal swipe share one index, and the corner badge shows
 * the page counter — or becomes the "Find screenshots" button when the DMM
 * gallery has not been probed yet.
 */
import { DMM_MAX_IMAGES } from "@/features/modal/dmm";
import { t } from "@/lib/i18n";
import { getReactDOMClient, hasReact, React } from "@/ui/react";
import {
  carouselState,
  getCarouselRevision,
  publishCarousel,
  subscribeCarousel,
} from "../carousel-state";

function ShotIcon(): unknown {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="8.5" cy="8.5" r="1.5" />
      <path d="M21 15l-5-5L5 21" />
    </svg>
  );
}

export interface CarouselHandlers {
  /** The explicit "probe DMM" action, owned by main.ts. */
  onFindShots(): void;
}

let handlers: CarouselHandlers | null = null;

export function setCarouselHandlers(next: CarouselHandlers): void {
  handlers = next;
}

function step(delta: number): void {
  const { images } = carouselState;
  if (images.length <= 1) return;
  carouselState.index =
    (carouselState.index + delta + images.length) % images.length;
  publishCarousel();
}

export function SceneCarousel(): unknown {
  React.useSyncExternalStore(
    subscribeCarousel,
    getCarouselRevision,
    getCarouselRevision
  );
  const { images, index, gallery } = carouselState;
  const total = images.length;

  // Horizontal swipe on the hero; the threshold and the 1.2 ratio keep a
  // mostly-vertical page scroll from turning into an image change.
  const [touch, setTouch] = React.useState<{ x: number; y: number } | null>(
    null
  );
  const onTouchStart = (event: {
    touches: ArrayLike<{ clientX: number; clientY: number }>;
  }) => {
    if (event.touches.length !== 1) {
      setTouch(null);
      return;
    }
    setTouch({
      x: event.touches[0]?.clientX ?? 0,
      y: event.touches[0]?.clientY ?? 0,
    });
  };
  const onTouchEnd = (event: {
    changedTouches: ArrayLike<{ clientX: number; clientY: number }>;
  }) => {
    const start = touch;
    setTouch(null);
    if (!start) return;
    const end = event.changedTouches[0];
    if (!end) return;
    const dx = end.clientX - start.x;
    const dy = end.clientY - start.y;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    step(dx < 0 ? 1 : -1);
  };

  if (!total) {
    return (
      <div className="sdr-carousel" data-sdr-carousel="">
        <div className="sdr-carousel-hero-empty">{t("carousel.noCover")}</div>
      </div>
    );
  }

  const withButton = (!!gallery.cid && !gallery.tried) || gallery.empty;
  const label = gallery.empty
    ? t("carousel.noShots")
    : gallery.loading
      ? t("carousel.finding", { found: gallery.found, max: DMM_MAX_IMAGES })
      : t("carousel.findShots");

  return (
    <div className="sdr-carousel" data-sdr-carousel="">
      {/* The hero is the swipe surface; arrows sit inside it like the DOM
          version, and the badge lives in its bottom-right corner. */}
      <div
        className="sdr-carousel-hero"
        data-sdr-carousel-hero=""
        style={{ backgroundImage: `url('${images[index] ?? ""}')` }}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        onTouchCancel={() => setTouch(null)}
      >
        <button
          type="button"
          className="sdr-carousel-nav sdr-carousel-prev"
          disabled={total <= 1}
          onClick={(event: { stopPropagation(): void }) => {
            event.stopPropagation();
            step(-1);
          }}
        >
          {"❮"}
        </button>
        <button
          type="button"
          className="sdr-carousel-nav sdr-carousel-next"
          disabled={total <= 1}
          onClick={(event: { stopPropagation(): void }) => {
            event.stopPropagation();
            step(1);
          }}
        >
          {"❯"}
        </button>

        <div className="sdr-carousel-badge" data-sdr-badge="">
          {withButton ? (
            <button
              type="button"
              className="sdr-carousel-shots"
              disabled={gallery.empty || gallery.loading}
              aria-label={label}
              title={
                gallery.empty
                  ? t("carousel.noShots.title")
                  : t("carousel.findShots.title")
              }
              onClick={(event: { stopPropagation(): void }) => {
                event.stopPropagation();
                if (gallery.empty) return;
                handlers?.onFindShots();
              }}
            >
              <ShotIcon />
              <span>{label}</span>
            </button>
          ) : (
            <span className="sdr-carousel-counter" data-sdr-counter="">
              {`${index + 1} / ${total}`}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

interface Root {
  render(node: unknown): void;
  unmount(): void;
}

let root: Root | null = null;

export function mountCarousel(container: Element): void {
  unmountCarousel();
  const client = getReactDOMClient();
  if (!client || !hasReact()) return;
  root = client.createRoot(container);
  root.render(React.createElement(SceneCarousel, null));
}

export function unmountCarousel(): void {
  root?.unmount();
  root = null;
}
