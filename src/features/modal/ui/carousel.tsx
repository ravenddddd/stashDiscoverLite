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
import { settingBool } from "@/config/settings-registry";
import type { TrailerResult } from "@/api/catalog";
import { pluginErrorMessage } from "@/api/plugin-op";
import { localImage } from "@/lib/image-cache";
import { t } from "@/lib/i18n";
import { LoadingIndicator } from "@/native/LoadingIndicator";
import {
  type LightboxEntry,
  openLightbox,
  refreshLightbox,
} from "@/ui/lightbox";
import { toast } from "@/ui/toast";
import {
  Badge,
  Carousel,
  CarouselItem,
  faPlay,
  faRotate,
  Icon,
  ProgressBar,
  Spinner,
} from "@/native/stash";
import { React } from "@/ui/react";
import { usePluginSettings } from "@/ui/use-plugin-settings";
import { isVideo, isTrailerSlide } from "../carousel-media";
import { type CarouselTrailer, useCarousel } from "../carousel-state";

/**
 * The image inside one slide: the cached file when the last sync downloaded
 * one, the source URL otherwise. Kept inside `CarouselItem` — the Bootstrap
 * carousel clones its direct children with the active props, and a wrapper
 * component would swallow them.
 */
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

function SlideImage(props: { url: string }): unknown {
  const trailer = useCarousel((state) => state.trailer);
  const images = useCarousel((state) => state.images);
  // The trailer item is a URL in the same list, so the arrows and indicators
  // count it without a second slide model.
  if (isTrailerSlide(props.url, trailer)) {
    return <TrailerSlide url={props.url} />;
  }
  const src = localImage(props.url) || props.url;
  if (!src) return null;
  const entries = galleryEntries(images, trailer);
  const at = entries.findIndex((entry) => entry.url === src);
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
      aria-label={t("carousel.openImage")}
      onClick={(event: { stopPropagation(): void }) => {
        event.stopPropagation();
        openLightbox(entries, at);
      }}
    >
      <img className="sdl-carousel-img" src={src} alt="" />
    </button>
  );
}

/** How often the carousel asks the backend how the download is going. */
const POLL_MS = 1500;
/** Consecutive failed polls before the slide gives up. */
const POLL_MISSES = 3;

function megabytes(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

/** One trailer slide; exported for its in-flight-answer tests. */
export function TrailerSlide(props: { url: string }): unknown {
  const settings = usePluginSettings();
  // Playback follows the reader's two settings: whether a slide that comes up
  // starts on its own (on by default) and whether it is muted (on by default —
  // every browser refuses an unmuted autoplay anyway).
  const autoplay = settingBool(settings, "trailerAutoplay");
  const muted = settingBool(settings, "trailerMuted");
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
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const position = useCarousel((state) => state.index);
  // The download is a Stash job and outlives the slide; its answers must not
  // reach a dead component, nor a slide that now shows another scene.
  const cancelled = React.useRef(false);

  const stopPolling = (): void => {
    if (timer.current !== null) {
      window.clearInterval(timer.current);
      timer.current = null;
    }
  };
  React.useEffect(() => {
    cancelled.current = false;
    return () => {
      cancelled.current = true;
      stopPolling();
    };
  }, []);

  const local =
    trailer?.local || (props.url.startsWith("/plugin/") ? props.url : "");
  const cover = images.find((url) => !!url && !isVideo(url)) || "";
  const poster = localImage(cover) || cover;
  // The carousel keeps every slide mounted and only moves them off screen, so
  // the trailer's video has to be told when its slide is no longer the one
  // being looked at.
  const showing = !!local && images.indexOf(props.url) === position;

  React.useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (showing && autoplay) {
      void video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }, [showing, local, autoplay]);

  // A download outlives the modal. When the slide comes back with a source
  // and no file, ask once: a running download shows its progress from here,
  // a finished one becomes the video. `ready` keeps the play button — opening
  // a dialog must not start a download by itself.
  const resumeTimer = React.useRef<number | null>(null);
  const resumeKey = React.useRef("");
  const resumeExternal = trailer?.external ?? "";
  const resumeEndpoint = trailer?.endpoint ?? "";
  const resumeScene = trailer?.sceneId ?? "";
  React.useEffect(() => {
    if (local || !resumeExternal) return;
    const key = `${resumeEndpoint}|${resumeScene}`;
    if (resumeKey.current === key) return;
    resumeKey.current = key;
    let missed = 0;
    const stop = (): void => {
      if (resumeTimer.current !== null) {
        window.clearInterval(resumeTimer.current);
        resumeTimer.current = null;
      }
    };
    const handle = (result: TrailerResult | null | undefined): void => {
      const current = useCarousel.getState().trailer;
      if (
        cancelled.current ||
        !current ||
        current.endpoint !== resumeEndpoint ||
        current.sceneId !== resumeScene
      ) {
        stop();
        return;
      }
      if (result?.url) {
        stop();
        setLoading(false);
        setProgress(null);
        setTrailerLocal(result.url);
        return;
      }
      if (result?.status === "downloading") {
        setLoading(true);
        setProgress({
          done: result.bytes ?? 0,
          total: result.total ?? 0,
        });
        return;
      }
      if (result?.status === "error") {
        // Say so now, so the first click on the slide is a forced retry
        // rather than a second look that only finds the same error.
        setError(
          result.error
            ? `${t("carousel.trailerFailed")}: ${result.error}`
            : t("carousel.trailerFailed")
        );
        stop();
        setLoading(false);
        setProgress(null);
        return;
      }
      // `ready` or no source: the play button is the reader's.
      stop();
      setLoading(false);
      setProgress(null);
    };
    const ask = (): void => {
      ensureTrailer(resumeEndpoint, resumeScene, resumeExternal)
        .then((result) => {
          missed = 0;
          handle(result);
        })
        .catch(() => {
          missed += 1;
          if (missed >= POLL_MISSES) stop();
        });
    };
    ask();
    resumeTimer.current = window.setInterval(ask, POLL_MS);
    return stop;
  }, [local, resumeExternal, resumeEndpoint, resumeScene, setTrailerLocal]);

  if (local) {
    return (
      <video
        ref={videoRef}
        className="sdl-carousel-video"
        src={local}
        controls
        autoPlay={autoplay}
        muted={muted}
        playsInline
      />
    );
  }

  const play = (): void => {
    if (!trailer || loading) return;
    const endpoint = trailer.endpoint;
    const sceneId = trailer.sceneId;
    const external = trailer.external;
    // A click on the retry glyph asks now: it clears the backend's hour-long
    // error backoff and resumes from the bytes the failed transfer left.
    const force = !!error;
    let missed = 0;
    let done = false;
    // `ready` stays the answer until the job starts writing progress (it may
    // wait in Stash's serial queue), so the job is queued once per play, not
    // once per poll.
    let started = false;
    // Answers are only useful while this slide is mounted and still shows the
    // trailer this play started for.
    const active = (): boolean => {
      if (done || cancelled.current) return false;
      const current = useCarousel.getState().trailer;
      return (
        !!current &&
        current.endpoint === endpoint &&
        current.sceneId === sceneId
      );
    };

    const finish = (): void => {
      done = true;
      stopPolling();
      setLoading(false);
      setProgress(null);
    };

    const fail = (inline: string, message: string): void => {
      if (!active()) return;
      setError(inline);
      toast(message, { variant: "danger" });
      finish();
    };

    const startPolling = (): void => {
      if (!active() || timer.current !== null) return;
      timer.current = window.setInterval(() => {
        if (!active()) {
          stopPolling();
          return;
        }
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
      if (!active()) return;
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
          downloadTrailer(
            endpoint,
            sceneId,
            result.source || external,
            force
          ).catch((error: unknown) => {
            fail(
              t("carousel.trailerFailed"),
              `${t("carousel.trailerFailed")}: ${pluginErrorMessage(error)}`
            );
          });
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
    ensureTrailer(endpoint, sceneId, external, force)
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
    // No hover tooltip, like the image slides: the slide already says what a
    // click does (or what failed) in its own caption, and an extra popup over
    // the same words is the clutter the picture slides dropped.
    <button
      type="button"
      className="sdl-carousel-trailer"
      aria-label={t("carousel.playTrailer")}
      onClick={(event: { stopPropagation(): void }) => {
        event.stopPropagation();
        play();
      }}
    >
      {poster ? <img className="sdl-carousel-img" src={poster} alt="" /> : null}
      {loading ? (
        // The page's own loading panel, as every other wait in the plugin: a
        // bordered spinner over the sentence. The progress bar is the one
        // thing a download has that a plain read does not.
        <span className="sdl-carousel-trailer-loading">
          <LoadingIndicator
            message={
              progress && progress.total > 0
                ? t("carousel.trailerProgress", {
                    done: megabytes(progress.done),
                    total: megabytes(progress.total),
                  })
                : t("carousel.fetchingTrailer")
            }
          />
          {progress && progress.total > 0 ? (
            <ProgressBar
              className="sdl-carousel-trailer-bar"
              now={percent}
              animated
              striped
            />
          ) : null}
        </span>
      ) : (
        // Native, as Stash's own player draws it: one large borderless glyph
        // centred on the poster with its sentence under it. A failure swaps
        // the glyph for the refresh mark — the slide retries on the next
        // click — at the same size, so the two states do not jump.
        <span className="sdl-carousel-trailer-play">
          <Icon icon={error ? faRotate : faPlay} />
          <span className="sdl-carousel-trailer-note">
            {error || t("carousel.playTrailer")}
          </span>
        </span>
      )}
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

  // A gallery that lands (or gains its trailer) while the lightbox is open
  // joins it in place; the viewed image is kept.
  React.useEffect(() => {
    refreshLightbox(galleryEntries(images, trailer));
  }, [images, trailer]);

  if (!total) {
    return (
      <div className="sdl-carousel" data-sdl-carousel-hero="">
        {shots === "unknown" ? (
          <div
            className="sdl-carousel-hero-empty sdl-carousel-shots-loading"
            role="status"
          >
            <Spinner animation="border" size="sm" />
            <span>{t("carousel.fetchingShots")}</span>
          </div>
        ) : (
          <div className="sdl-carousel-hero-empty">{t("carousel.noCover")}</div>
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
          className="sdl-carousel-noshots sdl-carousel-shots-loading"
          role="status"
        >
          <Spinner animation="border" size="sm" />
          {t("carousel.fetchingShots")}
        </Badge>
      ) : shots === "none" ? (
        <Badge variant="secondary" className="sdl-carousel-noshots">
          {t("carousel.noShots")}
        </Badge>
      ) : null}
    </div>
  );
}
