/**
 * The scene modal's image carousel, on Stash's Bootstrap Carousel.
 *
 * The component supplies the slide transition, touch swipe, the native side
 * controls and the indicator strip; the stage stays a fixed 800×538 dark frame
 * with the image contained, so slides of different shapes do not resize the
 * dialog. The page counter is hidden while the indicators are being tried.
 */
import { localImage } from "@/lib/image-cache";
import { t } from "@/lib/i18n";
import { Carousel, CarouselItem } from "@/native/stash";
import { React } from "@/ui/react";
import {
  carouselState,
  getCarouselRevision,
  publishCarousel,
  subscribeCarousel,
} from "../carousel-state";

/**
 * The image inside one slide: the cached file when the last sync downloaded
 * one, the source URL otherwise. Kept inside `CarouselItem` — the Bootstrap
 * carousel clones its direct children with the active props, and a wrapper
 * component would swallow them.
 */
function SlideImage(props: { url: string }): unknown {
  const src = localImage(props.url) || props.url;
  if (!src) return null;
  return <img className="sdr-carousel-img" src={src} alt="" />;
}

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
            <SlideImage url={url} />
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
