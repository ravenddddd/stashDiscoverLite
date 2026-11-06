/**
 * The scene modal's image carousel, on Stash's Bootstrap Carousel.
 *
 * The component supplies the slide transition, touch swipe, the native side
 * controls and the indicator strip; the stage stays a fixed 800×538 dark frame
 * with the image contained, so slides of different shapes do not resize the
 * dialog. The page counter is hidden while the indicators are being tried.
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

export function SceneCarousel(): unknown {
  React.useSyncExternalStore(
    subscribeCarousel,
    getCarouselRevision,
    getCarouselRevision
  );
  const { images, index, shots } = carouselState;
  const total = images.length;
  // A lone cover gets neither arrows nor a single-element indicator strip.
  const many = total > 1;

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
        controls={many}
        indicators={many}
        interval={null}
        keyboard={false}
        wrap
        slide={false}
        prevLabel={t("carousel.previousImage")}
        nextLabel={t("carousel.nextImage")}
      >
        {images.map((url, slide) => (
          <CarouselItem key={`${slide}-${url}`}>
            <img className="sdr-carousel-img" src={url} alt="" />
          </CarouselItem>
        ))}
      </Carousel>

      {shots === "none" ? (
        <span className="badge badge-secondary sdr-carousel-noshots">
          {t("carousel.noShots")}
        </span>
      ) : null}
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
