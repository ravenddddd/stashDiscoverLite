/**
 * The scene modal's image carousel, on Stash's Bootstrap Carousel.
 *
 * The component supplies the slide transition, touch swipe, the native side
 * controls and the indicator strip; the stage stays a fixed 800×538 dark frame
 * with the image contained, so slides of different shapes do not resize the
 * dialog. The page counter is hidden while the indicators are being tried.
 *
 * A preview trailer sits between the cover and the shots. Stash's page CSP
 * (`media-src blob: 'self'`) refuses an external `<video>`, so nothing plays
 * until the reader presses the slide's play button; `trailer.ensure` downloads
 * it into the plugin's assets and the same slide then renders a native video
 * element.
 */
import { downloadTrailer, ensureTrailer } from "@/api/catalog";
import type { TrailerResult } from "@/api/catalog";
import { pluginErrorMessage } from "@/api/plugin-op";
import { localImage } from "@/lib/image-cache";
import { t } from "@/lib/i18n";
import { toast } from "@/ui/toast";
import {
  Badge,
  Carousel,
  CarouselItem,
  faPlay,
  Icon,
  ProgressBar,
  Spinner,
} from "@/native/stash";
import { React } from "@/ui/react";
import { isVideo, isTrailerSlide } from "../carousel-media";
import { useCarousel } from "../carousel-state";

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
  if (isTrailerSlide(props.url, trailer)) {
    return <TrailerSlide url={props.url} />;
  }
  const src = localImage(props.url) || props.url;
  if (!src) return null;
  return <img className="sdr-carousel-img" src={src} alt="" />;
}

/** How often the carousel asks the backend how the download is going. */
const POLL_MS = 1500;
/** Consecutive failed polls before the slide gives up. */
const POLL_MISSES = 3;

function megabytes(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

function TrailerSlide(props: { url: string }): unknown {
  const trailer = useCarousel((state) => state.trailer);
  const images = useCarousel((state) => state.images);
  const setTrailerLocal = useCarousel((state) => state.setTrailerLocal);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState("");
  const [progress, setProgress] = React.useState<{
    done: number;
    total: number;
  } | null>(null);
  const timer = React.useRef<number | null>(null);

  const stopPolling = (): void => {
    if (timer.current !== null) {
      window.clearInterval(timer.current);
      timer.current = null;
    }
  };
  // The download is a Stash job and outlives the slide; the interval does
  // not, and would keep polling with a dead component's state.
  React.useEffect(() => stopPolling, []);

  const local =
    trailer?.local || (props.url.startsWith("/plugin/") ? props.url : "");
  const cover = images.find((url) => !!url && !isVideo(url)) || "";
  const poster = localImage(cover) || cover;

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

  const play = (): void => {
    if (!trailer || loading) return;
    const endpoint = trailer.endpoint;
    const sceneId = trailer.sceneId;
    const external = trailer.external;
    let missed = 0;
    let done = false;
    // `ready` stays the answer until the job starts writing progress (it may
    // wait in Stash's serial queue), so the job is queued once per play, not
    // once per poll.
    let started = false;

    const finish = (): void => {
      done = true;
      stopPolling();
      setLoading(false);
      setProgress(null);
    };

    const fail = (inline: string, message: string): void => {
      if (done) return;
      setError(inline);
      toast(message, { variant: "danger" });
      finish();
    };

    const startPolling = (): void => {
      if (done || timer.current !== null) return;
      timer.current = window.setInterval(() => {
        ensureTrailer(endpoint, sceneId, external)
          .then((result) => {
            missed = 0;
            handle(result);
          })
          .catch((error: unknown) => {
            missed += 1;
            if (missed < POLL_MISSES) return;
            fail(
              t("carousel.trailerFailed"),
              `${t("carousel.trailerFailed")}: ${pluginErrorMessage(error)}`
            );
          });
      }, POLL_MS);
    };

    const handle = (result: TrailerResult | null | undefined): void => {
      if (done) return;
      if (result?.url) {
        finish();
        setTrailerLocal(result.url);
        return;
      }
      if (result?.status === "downloading") {
        setProgress({
          done: result.bytes ?? 0,
          total: result.total ?? 0,
        });
        startPolling();
        return;
      }
      if (result?.status === "ready") {
        setProgress({ done: 0, total: 0 });
        startPolling();
        if (!started) {
          started = true;
          downloadTrailer(endpoint, sceneId, result.source || external).catch(
            (error: unknown) => {
              fail(
                t("carousel.trailerFailed"),
                `${t("carousel.trailerFailed")}: ${pluginErrorMessage(error)}`
              );
            }
          );
        }
        return;
      }
      if (result?.status === "error") {
        fail(
          t("carousel.noTrailer"),
          result.error
            ? `${t("carousel.trailerFailed")}: ${result.error}`
            : t("carousel.trailerFailed")
        );
        return;
      }
      setError(t("carousel.noTrailer"));
      finish();
    };

    setLoading(true);
    setError("");
    setProgress(null);
    ensureTrailer(endpoint, sceneId, external)
      .then(handle)
      .catch((error: unknown) => {
        fail(
          t("carousel.trailerFailed"),
          `${t("carousel.trailerFailed")}: ${pluginErrorMessage(error)}`
        );
      });
  };

  const percent =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.done / progress.total) * 100))
      : 0;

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
            ? progress && progress.total > 0
              ? t("carousel.trailerProgress", {
                  done: megabytes(progress.done),
                  total: megabytes(progress.total),
                })
              : t("carousel.fetchingTrailer")
            : error || t("carousel.playTrailer")}
        </span>
        {loading && progress && progress.total > 0 ? (
          <ProgressBar
            className="sdr-carousel-trailer-bar"
            now={percent}
            animated
            striped
          />
        ) : null}
      </span>
    </button>
  );
}

export function SceneCarousel(): unknown {
  const images = useCarousel((state) => state.images);
  const index = useCarousel((state) => state.index);
  const shots = useCarousel((state) => state.shots);
  const trailer = useCarousel((state) => state.trailer);
  const select = useCarousel((state) => state.select);
  const total = images.length;
  // A lone cover gets neither arrows nor a single-element indicator strip.
  const many = total > 1;
  // The video element draws its own seek bar along the bottom edge, where the
  // indicator strip would sit on top of it. The arrows stay: they are the way
  // out of the slide.
  const video = isTrailerSlide(images[index] ?? "", trailer);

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
        indicators={many && !video}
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
