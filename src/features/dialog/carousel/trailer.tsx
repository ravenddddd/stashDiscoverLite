/**
 * The preview trailer's slide.
 *
 * Stash's page CSP (`media-src blob: 'self'`) refuses an external `<video>`,
 * so nothing plays until the reader presses the slide's play button; the
 * background `trailer.ensure` job downloads it into the plugin's assets and
 * the same slide then renders a native video element. A download started
 * earlier — or by another slide — is adopted when the slide mounts, so
 * reopening the dialog shows its progress rather than offering a second copy.
 *
 * Both paths are one job: adopting and playing differ only in whether the job
 * may start the download and whether failures are worth a toast.
 */
import { downloadTrailer, ensureTrailer } from "@/api/catalog";
import type { TrailerResult } from "@/api/catalog";
import { pluginErrorMessage } from "@/api/plugin-op";
import { settingBool } from "@/config/settings-registry";
import { localImage } from "@/lib/image-cache";
import { t } from "@/lib/i18n";
import { LoadingIndicator } from "@/native/components/Shared/LoadingIndicator";
import { faPlay, faRotate, Icon, ProgressBar } from "@/native/stash";
import { React } from "@/ui/react";
import { toast } from "@/ui/toast";
import { usePluginSettings } from "@/ui/hooks/use-plugin-settings";
import { isVideo } from "./media";
import { useCarousel } from "./state";

/** How often the carousel asks the backend how the download is going. */
const POLL_MS = 1500;
/** Consecutive failed polls before the slide gives up. */
const POLL_MISSES = 3;

function megabytes(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

interface TrailerJob {
  /** Start the download when the backend says the source is ready. */
  wantDownload: boolean;
  /** Surface failures as a toast as well as inline. */
  toastErrors: boolean;
  /** Retry past the backend's error backoff — a click on the retry glyph. */
  force: boolean;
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
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const position = useCarousel((state) => state.index);
  // One job at a time, with its own poll timer: adopting a download on mount
  // and pressing play are the same loop with different rules.
  const timer = React.useRef<number | null>(null);
  const jobGen = React.useRef(0);
  // The download is a Stash job and outlives the slide; its answers must not
  // reach a dead component, nor a slide that now shows another scene.
  const cancelled = React.useRef(false);

  const stopTimer = (): void => {
    if (timer.current !== null) {
      window.clearInterval(timer.current);
      timer.current = null;
    }
  };
  React.useEffect(() => {
    cancelled.current = false;
    return () => {
      cancelled.current = true;
      stopTimer();
    };
  }, []);

  // `trailer` and the slide list are written together, so `trailer.local` is
  // the normal answer. The fallback covers the moment a refresh clears the
  // trailer before the list drops its local URL: without it the slide would
  // offer a play button with no job behind it.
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

  /**
   * Runs one ask-and-poll job, superseding any job already running.
   *
   * The generation is what lets a stale answer — a promise still in flight
   * when play took over from the mount-time adopt — fall on the floor instead
   * of writing into the newer job's state.
   */
  const startJob = (options: TrailerJob): number => {
    const generation = ++jobGen.current;
    stopTimer();
    const start = useCarousel.getState().trailer;
    if (!start) return generation;
    const endpoint = start.endpoint;
    const sceneId = start.sceneId;
    const external = start.external;
    let missed = 0;
    let started = false;
    let done = false;

    const active = (): boolean => {
      if (done || cancelled.current || generation !== jobGen.current) {
        return false;
      }
      const current = useCarousel.getState().trailer;
      return (
        !!current &&
        current.endpoint === endpoint &&
        current.sceneId === sceneId
      );
    };

    const finish = (): void => {
      done = true;
      stopTimer();
      setLoading(false);
      setProgress(null);
    };

    const fail = (inline: string, message?: string): void => {
      if (!active()) return;
      setError(inline);
      if (options.toastErrors && message) {
        toast(message, { variant: "danger" });
      }
      finish();
    };

    function startPolling(): void {
      if (!active() || timer.current !== null) return;
      timer.current = window.setInterval(() => {
        if (!active()) {
          stopTimer();
          return;
        }
        ask(false, false);
      }, POLL_MS);
    }

    const handle = (result: TrailerResult | null | undefined): void => {
      if (!active()) return;
      if (result?.url) {
        finish();
        setTrailerLocal(result.url);
        return;
      }
      if (result?.status === "downloading") {
        setLoading(true);
        setProgress({
          done: result.bytes ?? 0,
          total: result.total ?? 0,
        });
        startPolling();
        return;
      }
      if (result?.status === "ready") {
        if (!options.wantDownload) {
          // Opening the dialog adopts a download; it must never start one.
          finish();
          return;
        }
        setProgress({ done: 0, total: 0 });
        startPolling();
        if (!started) {
          started = true;
          downloadTrailer(
            endpoint,
            sceneId,
            result.source || external,
            options.force
          ).catch((error: unknown) => {
            fail(
              t("sdl.dialog.carousel.trailerFailed"),
              `${t("sdl.dialog.carousel.trailerFailed")}: ${pluginErrorMessage(error)}`
            );
          });
        }
        return;
      }
      if (result?.status === "error") {
        if (options.toastErrors) {
          fail(
            t("sdl.dialog.carousel.noTrailer"),
            result.error
              ? `${t("sdl.dialog.carousel.trailerFailed")}: ${result.error}`
              : t("sdl.dialog.carousel.trailerFailed")
          );
          return;
        }
        // Adopting: say so inline, so the first click on the slide is a forced
        // retry rather than a second look that only finds the same error.
        fail(
          result.error
            ? `${t("sdl.dialog.carousel.trailerFailed")}: ${result.error}`
            : t("sdl.dialog.carousel.trailerFailed")
        );
        return;
      }
      if (options.wantDownload) setError(t("sdl.dialog.carousel.noTrailer"));
      finish();
    };

    function ask(force: boolean, initial: boolean): void {
      ensureTrailer(endpoint, sceneId, external, force)
        .then((result) => {
          missed = 0;
          handle(result);
        })
        .catch((error: unknown) => {
          if (!active()) return;
          // A click's first ask fails the whole job; a poll gets the same
          // patience an adopted download gets.
          if (initial && options.wantDownload) {
            fail(
              t("sdl.dialog.carousel.trailerFailed"),
              `${t("sdl.dialog.carousel.trailerFailed")}: ${pluginErrorMessage(error)}`
            );
            return;
          }
          missed += 1;
          if (missed < POLL_MISSES) return;
          if (options.toastErrors) {
            fail(
              t("sdl.dialog.carousel.trailerFailed"),
              `${t("sdl.dialog.carousel.trailerFailed")}: ${pluginErrorMessage(error)}`
            );
          } else {
            stopTimer();
          }
        });
    }

    if (options.wantDownload) {
      setLoading(true);
      setError("");
      setProgress(null);
    }
    ask(options.force, true);
    if (!options.wantDownload) startPolling();
    return generation;
  };

  // A download outlives the dialog. When the slide comes back with a source
  // and no file, adopt it: a running download shows its progress from here,
  // a finished one becomes the video. `ready` keeps the play button — opening
  // a dialog must not start a download by itself.
  const resumeKey = React.useRef("");
  const resumeExternal = trailer?.external ?? "";
  const resumeEndpoint = trailer?.endpoint ?? "";
  const resumeScene = trailer?.sceneId ?? "";
  React.useEffect(() => {
    if (local || !resumeExternal) return;
    // A new source for the same scene is a new question: ask it again.
    const key = `${resumeEndpoint}|${resumeScene}|${resumeExternal}`;
    if (resumeKey.current === key) return;
    resumeKey.current = key;
    const generation = startJob({
      wantDownload: false,
      toastErrors: false,
      force: false,
    });
    return () => {
      // Only the job this effect started; a play that took over owns the timer.
      if (jobGen.current === generation) stopTimer();
    };
  }, [local, resumeExternal, resumeEndpoint, resumeScene]);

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
    startJob({ wantDownload: true, toastErrors: true, force: !!error });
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
      aria-label={t("sdl.dialog.carousel.playTrailer")}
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
                ? t("sdl.dialog.carousel.trailerProgress", {
                    done: megabytes(progress.done),
                    total: megabytes(progress.total),
                  })
                : t("sdl.dialog.carousel.fetchingTrailer")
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
            {error || t("sdl.dialog.carousel.playTrailer")}
          </span>
        </span>
      )}
    </button>
  );
}
