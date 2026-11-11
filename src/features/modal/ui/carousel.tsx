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
import { Badge, Carousel, CarouselItem, Spinner } from "@/native/stash";
// biome-ignore lint/correctness/noUnusedImports: JSX uses it (classic transform)
import { React } from "@/ui/react";
import { useCarousel } from "../carousel-state";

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

export function SceneCarousel(): unknown {
  const images = useCarousel((state) => state.images);
  const index = useCarousel((state) => state.index);
  const shots = useCarousel((state) => state.shots);
  const select = useCarousel((state) => state.select);
  const total = images.length;
  // A lone cover gets neither arrows nor a single-element indicator strip.
  const many = total > 1;

  if (!total) {
    return (
      <div className="sdr-carousel" data-sdr-carousel-hero="">
        {shots === "unknown" ? (
          <div
            className="sdr-carousel-hero-empty sdr-carousel-shots-loading"
            role="status"
          >
            <Spinner animation="border" size="sm" />
            <span>{t("carousel.fetchingShots")}</span>
          </div>
        ) : (
          <div className="sdr-carousel-hero-empty">{t("carousel.noCover")}</div>
        )}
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

      {shots === "unknown" ? (
        <Badge
          variant="secondary"
          className="sdr-carousel-noshots sdr-carousel-shots-loading"
          role="status"
        >
          <Spinner animation="border" size="sm" />
          {t("carousel.fetchingShots")}
        </Badge>
      ) : shots === "none" ? (
        <Badge variant="secondary" className="sdr-carousel-noshots">
          {t("carousel.noShots")}
        </Badge>
      ) : null}
    </div>
  );
}
