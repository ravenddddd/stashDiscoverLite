/**
 * The trailer default the plugin applies to Stash's lightbox video: mute.
 *
 * Stash's lightbox renders a bare `<video loop>` and starts it from its own
 * mount timer; nothing mutes it. `trailerMuted` is applied here as the element
 * appears, before Stash plays it, and the control bar lets the reader turn the
 * sound on.
 *
 * Playback is deliberately left alone: Stash re-arms that timer on every
 * render, so pausing after it loses to the next render, and answering `play`
 * events with a pause ended up taking the control bar's own play with it. The
 * plugin also stopped touching the element's mouse events — keeping Stash's
 * click-to-page rule off the video broke the lightbox's own buttons — so a
 * click on the video pages the gallery, as Stash means it to.
 *
 * Only the plugin's own trailer files are touched. A video is a trailer when
 * its URL is one of the entries the plugin just handed over, so Stash's own
 * lightboxes on other pages keep their behaviour.
 */

/** Elements this module already configured: the mute applies once per mount. */
const applied = new WeakSet<HTMLVideoElement>();

/** The path part of a URL, relative or absolute; the query is not compared. */
function pathOf(value: string): string {
  try {
    return new URL(value, window.location.href).pathname;
  } catch {
    return value;
  }
}

/** Whether `video` is one of the trailer files the plugin handed to the lightbox. */
export function isTrailerVideo(
  video: HTMLVideoElement,
  urls: readonly string[]
): boolean {
  if (!urls.length) return false;
  const seen = [video.getAttribute("src") ?? "", video.currentSrc || ""]
    .filter(Boolean)
    .map(pathOf);
  return urls.some((url) => seen.includes(pathOf(url)));
}

/**
 * Applies the mute default to one trailer video, once per element.
 *
 * The lightbox mounts a fresh element for every visit to the slide, so a
 * reader who unmutes and pages away comes back to a muted video: "start
 * muted" describes the start of a playback, exactly like the carousel's
 * default. Controls are added so the reader can unmute; nothing else about
 * the element is changed.
 */
export function applyTrailerPlayback(
  video: HTMLVideoElement,
  muted: boolean
): void {
  if (applied.has(video)) return;
  applied.add(video);
  video.controls = true;
  video.playsInline = true;
  video.muted = muted;
}

/** Configures the trailer videos inside one lightbox root. */
export function applyLightboxTrailers(
  root: ParentNode,
  urls: readonly string[],
  muted: boolean
): void {
  if (!urls.length) return;
  // The main slide only: the navigation strip renders its own videos, and
  // those are Stash's thumbnails, not the file the reader asked to play.
  for (const video of root.querySelectorAll(".Lightbox-carousel-image video")) {
    if (video instanceof HTMLVideoElement && isTrailerVideo(video, urls)) {
      applyTrailerPlayback(video, muted);
    }
  }
}
