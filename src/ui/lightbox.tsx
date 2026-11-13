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
 * draws as a looping `<video>` and plays on the click.
 */
import { pluginApi } from "@/native/plugin-api";
import { React } from "@/ui/react";

/** One entry of the gallery the lightbox pages through. */
export interface LightboxEntry {
  url: string;
  /** A playable video (the cached trailer); Stash loops it and plays on click. */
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
}) => void;

let open: ShowLightbox | null = null;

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
  open({
    images: list.map(entryOf),
    initialIndex: Math.max(0, Math.min(index, list.length - 1)),
    showNavigation: true,
    slideshowEnabled: false,
  });
  return true;
}
