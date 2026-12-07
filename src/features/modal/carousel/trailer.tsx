/**
 * The preview trailer's slide.
 *
 * Stash's page CSP (`media-src blob: 'self'`) refuses an external `<video>`,
 * so nothing plays until the reader presses the slide's play button; the
 * background `trailer.ensure` job downloads it into the plugin's assets and
 * the same slide then renders a native video element. A download started
 * earlier — or by another slide — is adopted when the slide mounts, so
 * reopening the modal shows its progress rather than offering a second copy.
 */
import { downloadTrailer, ensureTrailer } from "@/api/catalog";
import type { TrailerResult } from "@/api/catalog";
import { pluginErrorMessage } from "@/api/plugin-op";
import { settingBool } from "@/config/settings-registry";
import { localImage } from "@/lib/image-cache";
import { t } from "@/lib/i18n";
import { LoadingIndicator } from "@/native/LoadingIndicator";
import { faPlay, faRotate, Icon, ProgressBar } from "@/native/stash";
import { React } from "@/ui/react";
import { toast } from "@/ui/toast";
import { usePluginSettings } from "@/ui/use-plugin-settings";
import { isVideo } from "./media";
import { useCarousel } from "./state";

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
