/**
 * The scene dialog's image carousel, on Stash's Bootstrap Carousel.
 *
 * The component supplies the slide transition, touch swipe, the native side
 * controls and the indicator strip; the stage stays a fixed 800×538 dark frame
 * with the image contained, so slides of different shapes do not resize the
 * dialog. The page counter is hidden while the indicators are being tried.
 *
 * A preview trailer sits between the cover and the shots. Its slide is
 * `trailer.tsx`; here it is one more URL in the list, so the arrows and the
 * indicators count it without a second slide model.
 */
import { localImage } from "@/lib/image-cache";
import { t } from "@/lib/i18n";
import { Badge, Carousel, CarouselItem, Spinner } from "@/native/stash";
import {
  type LightboxEntry,
  openLightbox,
  refreshLightbox,
} from "@/ui/lightbox/lightbox";
import { React } from "@/ui/react";
import { useLocale } from "@/ui/hooks/use-locale";
import { Tip } from "@/ui/tip";
import { sceneActionHandlers } from "../actions/handlers";
import { isTrailerSlide } from "./media";
import { type CarouselTrailer, useCarousel } from "./state";
import { TrailerSlide } from "./trailer";

/**
 * The gallery the lightbox pages through: the cover, the screenshots and the
 * cached trailer. The trailer joins only once its file is in the cache — the
 * page refuses an external video, and the trailer slide owns the download.
 */
function galleryEntries(
  images: readonly string[],
  trailer: CarouselTrailer | null
): LightboxEntry[] {
  const entries: LightboxEntry[] = [];
  for (const url of images) {
    if (!url) continue;
    if (isTrailerSlide(url, trailer)) {
      if (trailer?.local) entries.push({ url: trailer.local, video: true });
      continue;
    }
    entries.push({ url: localImage(url) || url });
  }
  return entries;
}

/**
 * The image inside one slide: the cached file when the last sync downloaded
 * one, the source URL otherwise. Kept inside `CarouselItem` — the Bootstrap
 * carousel clones its direct children with the active props, and a wrapper
 * component would swallow them.
 */
function SlideImage(props: { url: string; entries: LightboxEntry[] }): unknown {
  const trailer = useCarousel((state) => state.trailer);
  if (isTrailerSlide(props.url, trailer)) {
    return <TrailerSlide url={props.url} />;
  }
  const src = localImage(props.url) || props.url;
  if (!src) return null;
  const at = props.entries.findIndex((entry) => entry.url === src);
  if (at < 0) {
    return <img className="sdl-carousel-img" src={src} alt="" />;
  }
  // No tooltip on the image itself: the whole stage is one click target and a
  // hover mark over a picture reads as clutter. The accessible name stays, so
  // a keyboard user still hears what the button does.
  return (
    <button
      type="button"
      className="sdl-carousel-zoom"
      aria-label={t("sdl.dialog.carousel.openImage")}
      onClick={(event: { stopPropagation(): void }) => {
        event.stopPropagation();
        openLightbox(props.entries, at);
      }}
    >
      <img className="sdl-carousel-img" src={src} alt="" />
    </button>
  );
}

export function SceneCarousel(): unknown {
  // The badge label and its tip are translated at render; subscribing to the
  // locale makes a language change repaint them together.
  useLocale();
  const images = useCarousel((state) => state.images);
  const index = useCarousel((state) => state.index);
  const shots = useCarousel((state) => state.shots);
  const noShots = useCarousel((state) => state.noShots);
  // The corner badge re-fetches on click; its tip only says why it is empty.
  const tip = noShots
    ? t(`sdl.dialog.carousel.noShots.${noShots.reason}`, {
        rule: noShots.rule,
      })
    : "";
  const noShotsButton = (
    <button
      type="button"
      className="sdl-carousel-noshots-action"
      onClick={() => {
        void sceneActionHandlers()?.refetchShots();
      }}
    >
      <Badge variant="secondary" className="sdl-carousel-noshots">
        {t("sdl.dialog.carousel.noShots")}
      </Badge>
    </button>
  );
  const trailer = useCarousel((state) => state.trailer);
  const select = useCarousel((state) => state.select);
  const total = images.length;
  // A lone cover gets neither arrows nor a single-element indicator strip.
  const many = total > 1;
  // The video element draws its own seek bar along the bottom edge, where the
  // indicator strip would sit on top of it. The arrows stay: they are the way
  // out of the slide.
  const video = isTrailerSlide(images[index] ?? "", trailer);

  // One gallery, shared by every slide's zoom and by the lightbox: the slide
  // list changes as a whole, so the entries never differ between slides.
  const entries = React.useMemo(
    () => galleryEntries(images, trailer),
    [images, trailer]
  );

  // A gallery that lands (or gains its trailer) while the lightbox is open
  // joins it in place; the viewed image is kept.
  React.useEffect(() => {
    refreshLightbox(entries);
  }, [entries]);

  if (!total) {
    return (
      <div className="sdl-carousel" data-sdl-carousel-hero="">
        {shots === "unknown" ? (
          <div
            className="sdl-carousel-hero-empty sdl-carousel-shots-loading text-muted"
            role="status"
          >
            <Spinner animation="border" size="sm" />
            <span>{t("sdl.dialog.carousel.fetchingShots")}</span>
          </div>
        ) : (
          <div className="sdl-carousel-hero-empty text-muted">
            {t("sdl.dialog.carousel.noCover")}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="sdl-carousel" data-sdl-carousel-hero="">
      <Carousel
        activeIndex={index}
        onSelect={(next: number) => select(next)}
        controls={many}
        indicators={many && !video}
        interval={null}
        keyboard={false}
        wrap
        slide={false}
        prevLabel={t("native.pagination.previous")}
        nextLabel={t("native.pagination.next")}
      >
        {images.map((url) => (
          <CarouselItem key={url}>
            <SlideImage url={url} entries={entries} />
          </CarouselItem>
        ))}
      </Carousel>

      {shots === "unknown" ? (
        <Badge
          variant="secondary"
          className="sdl-carousel-noshots sdl-carousel-shots-loading"
          role="status"
        >
          <Spinner animation="border" size="sm" />
          {t("sdl.dialog.carousel.fetchingShots")}
        </Badge>
      ) : shots === "none" ? (
        <Tip label={tip}>{noShotsButton}</Tip>
      ) : null}
    </div>
  );
}
