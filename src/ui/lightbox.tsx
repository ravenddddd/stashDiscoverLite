// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * Stash's own lightbox, reached through `PluginApi.hooks.useLightbox`.
 *
 * The hook reads Stash's `LightboxProvider`, which wraps the app's routed
 * content; the plugin's scene dialog renders in its own React root, outside
 * it. A bridge component is patched into the main nav — which sits inside the
 * provider — and hands the hook's opener to the rest of the plugin, the same
 * seam `ui/toast` uses for Stash's toasts.
 *
 * The lightbox takes plain URLs (`paths.image`), so a shot can be shown from
 * the shot cache or from its source host without making it a Stash image. An
 * entry marked as a video gets a `VideoFile` visual file, which the lightbox
 * draws as a looping `<video>`; the plugin gives it a control bar and the
 * trailer playback defaults (`ui/lightbox-playback`).
 */
import { pluginSettingsSnapshot } from "@/config/plugin-settings";
import { settingBool } from "@/config/settings-registry";
import { pluginApi } from "@/native/plugin-api";
import { React } from "@/ui/react";
import { applyLightboxTrailers } from "@/ui/lightbox-playback";

/** One entry of the gallery the lightbox pages through. */
export interface LightboxEntry {
  url: string;
  /** A playable video (the cached trailer); Stash loops it. */
  video?: boolean;
}

type ShowLightbox = (props: {
  images: Array<{
    paths: { image?: string };
    visual_files?: Array<{
      __typename?: string;
      path?: string;
      width?: number;
      height?: number;
      video_codec?: string;
    }>;
  }>;
  initialIndex?: number;
  showNavigation?: boolean;
  slideshowEnabled?: boolean;
  onClose?: () => void;
}) => void;

let open: ShowLightbox | null = null;
/** The lightbox is ours and showing: a later gallery update joins it. */
let showing = false;
/** When the lightbox was last closed, for the dialog's popstate guard. */
let closedAt = 0;
/** What was last handed over, so an update can keep the viewed image. */
let shown: { entries: LightboxEntry[]; index: number } = {
  entries: [],
  index: 0,
};
// Whether the video post-processing is already watching the document.
let watching = false;
// Holds the dialog's scroll lock while Stash's lightbox cleans up.
let lock: MutationObserver | null = null;

/**
 * Keeps the page locked across the lightbox's own cleanup.
 *
 * Closing the lightbox writes `overflow: auto` on the body; the scrollbar
 * would flash for a frame before anything could put it back. A mutation
 * observer runs before the next paint, so the write is corrected without the
 * frame ever showing.
 */
function holdScroll(): void {
  if (lock || typeof MutationObserver === "undefined") return;
  const enforce = (): void => {
    if (!document.querySelector(".sdl-scene-dialog")) return;
    if (document.body.style.overflow !== "hidden") {
      document.body.style.overflow = "hidden";
    }
  };
  enforce();
  lock = new MutationObserver(enforce);
  lock.observe(document.body, { attributes: true, attributeFilter: ["style"] });
}

function releaseScroll(): void {
  lock?.disconnect();
  lock = null;
}

/**
 * The trailer default this hook can apply.
 *
 * Read at the moment a video appears rather than subscribed: the settings
 * page lives elsewhere, and a change made while the lightbox is open can wait
 * for the next open. `trailerAutoplay` is not read here: Stash's lightbox
 * starts its videos itself, and overriding that timer reliably was not
 * possible without taking the control bar's own play with it — the settings
 * hint says so.
 */
function trailerMuted(): boolean {
  return settingBool(pluginSettingsSnapshot(), "trailerMuted");
}

/**
 * Gives the lightbox's trailer videos their control bar and the mute default.
 * Stash renders a bare `<video>` and its mount timer starts it with sound;
 * `ui/lightbox-playback` sets the mute before that. Playback and the video's
 * own clicks are left to Stash. Only the files this plugin handed over are
 * touched — matched by URL — so Stash's own lightboxes keep their way.
 */
function watchVideos(): void {
  if (watching || typeof MutationObserver === "undefined") return;
  watching = true;
  const fix = (): void => {
    if (!document.querySelector(".Lightbox")) return;
    const urls = shown.entries
      .filter((entry) => entry.video)
      .map((entry) => entry.url);
    if (!urls.length) return;
    applyLightboxTrailers(document, urls, trailerMuted());
  };
  fix();
  // The lightbox mounts under Suspense and mounts a video only when its slide
  // is within reach, so new elements have to be caught as they appear.
  new MutationObserver(fix).observe(document.body, {
    childList: true,
    subtree: true,
  });
}

/**
 * Rendered by the nav patch, inside `LightboxProvider`.
 *
 * The hook exists for this install or it does not; the check is a constant,
 * so the hook order never changes between renders.
 */
export function LightboxBridge(): unknown {
  const useLightbox = pluginApi()?.hooks?.useLightbox as
    | (() => ShowLightbox)
    | undefined;
  // biome-ignore lint/correctness/useHookAtTopLevel: the host either exposes the lightbox hook or does not; that cannot change mid-session.
  const showLightbox = useLightbox ? useLightbox() : null;
  React.useEffect(() => {
    open = showLightbox;
    return () => {
      if (open === showLightbox) open = null;
    };
  }, [showLightbox]);
  return null;
}

/** The lightbox entry for one URL, video or still. */
function entryOf(entry: LightboxEntry): {
  paths: { image: string };
  visual_files?: Array<{
    __typename: string;
    path: string;
    width: number;
    height: number;
    video_codec: string;
  }>;
} {
  if (!entry.video) return { paths: { image: entry.url } };
  return {
    paths: { image: entry.url },
    // Stash decides by `__typename === "VideoFile"`; the dimensions are 0 so
    // the lightbox measures the video itself.
    visual_files: [
      {
        __typename: "VideoFile",
        path: entry.url,
        width: 0,
        height: 0,
        video_codec: "h264",
      },
    ],
  };
}

/**
 * Whether the lightbox closed a moment ago.
 *
 * Closing it steps back through its own history entry, and that popstate
 * reaches the document after the lightbox has already unmounted — too late to
 * tell it apart by the DOM. The scene dialog asks this before treating a
 * popstate as a page navigation.
 */
export function lightboxJustClosed(now = Date.now()): boolean {
  return closedAt > 0 && now - closedAt < 1500;
}

/** Hands one gallery to the lightbox; the only place `open` is called. */
function show(list: LightboxEntry[], index: number): boolean {
  if (!open || !list.length) return false;
  const at = Math.max(0, Math.min(index, list.length - 1));
  holdScroll();
  open({
    images: list.map(entryOf),
    initialIndex: at,
    showNavigation: true,
    slideshowEnabled: false,
    onClose: () => {
      showing = false;
      closedAt = Date.now();
      // Stash's lightbox leaves `body.style.overflow = "auto"` behind (its
      // cleanup runs after this callback). The observer holds it at `hidden`
      // until that cleanup has run, then the dialog's own class answers again.
      window.setTimeout(() => {
        releaseScroll();
        if (document.querySelector(".sdl-scene-dialog")) {
          document.body.style.overflow = "";
        }
      }, 0);
    },
  });
  showing = true;
  shown = { entries: list, index: at };
  return true;
}

/**
 * Opens the native lightbox on this gallery.
 *
 * Returns false when this Stash does not expose the hook, so the caller can
 * leave the click alone rather than swallowing it.
 */
export function openLightbox(
  entries: readonly LightboxEntry[],
  index = 0
): boolean {
  const list = entries.filter((entry) => !!entry.url);
  if (!open || !list.length) return false;
  watchVideos();
  return show(list, index);
}

/**
 * Replaces the open lightbox's gallery — a shot list that finished loading
 * joins it in place instead of making the reader close and reopen.
 *
 * The image on screen is kept by its URL: an append leaves the index alone,
 * and a new trailer inserted before the shots does not shift it either.
 */
export function refreshLightbox(entries: readonly LightboxEntry[]): boolean {
  if (!showing) return false;
  const list = entries.filter((entry) => !!entry.url);
  if (!list.length) return false;
  const keep = shown.entries[shown.index]?.url ?? "";
  const at = keep
    ? Math.max(
        0,
        list.findIndex((entry) => entry.url === keep)
      )
    : 0;
  return show(list, at);
}
