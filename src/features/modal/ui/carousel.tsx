/**
 * The scene modal's image carousel, on Stash's Bootstrap Carousel.
 *
 * The component supplies the slide transition, touch swipe and the native
 * indicator strip; the stage stays a fixed 800×538 dark frame with the image
 * contained, so slides of different shapes do not resize the dialog. The
 * arrows remain ours (Bootstrap's control links are anchors with `href="#"`,
 * which would touch the page URL), and the page counter is hidden while the
 * indicators are being tried.
 */
import { t } from "@/lib/i18n";
import { Carousel, CarouselItem } from "@/native/stash";
import { getReactDOMClient, hasReact, React } from "@/ui/react";
import {
  carouselState,
  getCarouselRevision,
  publishCarousel,
  subscribeCarousel,
} from "../carousel-state";

function select(index: number): void {
  if (index === carouselState.index) return;
  carouselState.index = index;
  publishCarousel();
}

function step(delta: number): void {
  const total = carouselState.images.length;
  if (total <= 1) return;
  select((carouselState.index + delta + total) % total);
}

export function SceneCarousel(): unknown {
  React.useSyncExternalStore(
    subscribeCarousel,
    getCarouselRevision,
    getCarouselRevision
  );
  const { images, index } = carouselState;
  const total = images.length;

  if (!total) {
    return (
      <div className="sdr-carousel" data-sdr-carousel-hero="">
        <div className="sdr-carousel-hero-empty">{t("carousel.noCover")}</div>
      </div>
    );
  }

  return (
    <div className="sdr-carousel" data-sdr-carousel-hero="">
      <Carousel
        activeIndex={index}
        onSelect={(next: number) => select(next)}
        controls={false}
        indicators
        interval={null}
        keyboard={false}
        wrap
      >
        {images.map((url, slide) => (
          <CarouselItem key={`${slide}-${url}`}>
            <img className="sdr-carousel-img" src={url} alt="" />
          </CarouselItem>
        ))}
      </Carousel>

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
