/**
 * The scene modal's image carousel, on Stash's Bootstrap Carousel.
 *
 * The component supplies the slide transition, touch swipe, the native side
 * controls and the indicator strip; the stage stays a fixed 800×538 dark frame
 * with the image contained, so slides of different shapes do not resize the
 * dialog. The page counter is hidden while the indicators are being tried.
 *
 * A preview trailer sits between the cover and the shots. Its rule says how
 * it is reached: a `cache: always` preview (data18, whose host needs a
 * Referer the browser cannot send) is downloaded by `trailer.ensure` when the
 * reader presses play; a `cache: auto` preview (DMM) plays from its own host
 * first and falls back to that download when the browser cannot play it.
 */
import { ensureTrailer } from "@/api/catalog";
import { localImage } from "@/lib/image-cache";
import { hostOf, hostVerdict, rememberHost } from "@/lib/scraper-network";
import { t } from "@/lib/i18n";
import {
  Badge,
  Carousel,
  CarouselItem,
  faPlay,
  Icon,
  Spinner,
} from "@/native/stash";
import { React } from "@/ui/react";
import { useCarousel } from "../carousel-state";

function isVideo(url: string): boolean {
  return /\.mp4($|\?)/i.test(url);
}

/**
 * The image inside one slide: the cached file when the last sync downloaded
 * one, the source URL otherwise. Kept inside `CarouselItem` — the Bootstrap
 * carousel clones its direct children with the active props, and a wrapper
 * component would swallow them.
 */
function SlideImage(props: { url: string }): unknown {
  const trailer = useCarousel((state) => state.trailer);
  // The trailer item is a URL in the same list, so the arrows and indicators
  // count it without a second slide model.
  if (
    isVideo(props.url) ||
    (trailer && (props.url === trailer.external || props.url === trailer.local))
  ) {
    return <TrailerSlide url={props.url} />;
  }
  const src = localImage(props.url) || props.url;
  if (!src) return null;
  return <img className="sdr-carousel-img" src={src} alt="" />;
}

function TrailerSlide(props: { url: string }): unknown {
  const trailer = useCarousel((state) => state.trailer);
  const images = useCarousel((state) => state.images);
  const setTrailerLocal = useCarousel((state) => state.setTrailerLocal);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState("");
  const [direct, setDirect] = React.useState(false);

  const local =
    trailer?.local || (props.url.startsWith("/plugin/") ? props.url : "");
  const cover = images.find((url) => !!url && !isVideo(url)) || "";
  const poster = localImage(cover) || cover;
  const host = trailer?.external ? hostOf(trailer.external) : "";

  if (local) {
    return (
      <video
        className="sdr-carousel-video"
        src={local}
        controls
        autoPlay
        muted
        playsInline
      />
    );
  }

  const download = (): void => {
    if (!trailer || loading) return;
    setLoading(true);
    setError("");
    ensureTrailer(trailer.endpoint, trailer.sceneId, trailer.external)
      .then((result) => {
        setDirect(false);
        if (result?.url) setTrailerLocal(result.url);
        else setError(t("carousel.noTrailer"));
      })
      .catch(() => {
        setDirect(false);
        setError(t("carousel.trailerFailed"));
      })
      .finally(() => setLoading(false));
  };

  const play = (): void => {
    if (!trailer || loading) return;
    // `cache: auto` lets this browser play from the preview's own host; the
    // backend download is only the fallback when it cannot. A host already
    // checked as unreachable goes straight to the download.
    if (trailer.cache === "auto" && trailer.external) {
      const known = host ? hostVerdict(host) : undefined;
      if (known && !known.ok) {
        download();
        return;
      }
      setError("");
      setDirect(true);
      return;
    }
    download();
  };

  if (direct && trailer) {
    return (
      <video
        className="sdr-carousel-video"
        src={trailer.external}
        controls
        autoPlay
        muted
        playsInline
        onLoadedData={() => {
          if (host) rememberHost(host, true);
        }}
        onError={() => {
          if (host) rememberHost(host, false);
          setDirect(false);
          download();
        }}
      />
    );
  }

  return (
    <button
      type="button"
      className="sdr-carousel-trailer"
      aria-label={t("carousel.playTrailer")}
      onClick={(event: { stopPropagation(): void }) => {
        event.stopPropagation();
        play();
      }}
    >
      {poster ? <img className="sdr-carousel-img" src={poster} alt="" /> : null}
      <span className="sdr-carousel-trailer-play">
        {loading ? (
          <Spinner animation="border" size="sm" />
        ) : (
          <Icon icon={faPlay} />
        )}
        <span>
          {loading
            ? t("carousel.fetchingTrailer")
            : error || t("carousel.playTrailer")}
        </span>
      </span>
    </button>
  );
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
