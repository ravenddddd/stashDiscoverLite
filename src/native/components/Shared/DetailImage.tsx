/**
 * Copied from Stash, ui/v2.5/src/components/Shared/DetailImage.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../../stash; the placeholder spinner is the
 * plugin's own (it keeps the header box open while the portrait loads) and
 * its sentence is Stash's `loading.generic`. An SVG without an intrinsic size
 * (a logo that only declares a `viewBox`) lays out at 0x0 in an `<img>`, so
 * Stash gives it a width from a detached clone of the node; the browser's own
 * size for the loaded SVG is used and the aspect ratio still decides the
 * height. The props are narrowed to `className`, `src` and `alt` (no
 * arbitrary `<img>` pass-through), and `PatchComponent` is dropped.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
import { tn } from "@/lib/i18n";
import { React, Spinner } from "../../stash";

export function DetailImage(props: {
  className?: string;
  src?: string;
  alt?: string;
}): unknown {
  const ref = React.useRef<HTMLImageElement | null>(null);
  const [loaded, setLoaded] = React.useState(false);

  const fixWidth = React.useCallback(() => {
    const img = ref.current;
    if (!img) return;
    const rootSize =
      parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const fallback = Math.round(rootSize * 30);
    if (img.naturalWidth === 0) {
      img.setAttribute("width", String(fallback));
      return;
    }
    const clone = img.cloneNode() as HTMLImageElement;
    img.setAttribute("width", String(clone.naturalWidth || fallback));
  }, []);

  React.useLayoutEffect(() => {
    fixWidth();
  }, [props.src, fixWidth]);

  // A new source is a new download: the placeholder comes back until it
  // lands. The header floats the portrait beside the text, so an image with
  // no height yet leaves the text at the left edge and moves it — and
  // everything below — when the picture arrives. The placeholder holds that
  // box open in the meantime.
  React.useEffect(() => {
    setLoaded(false);
    // A cached picture (the same portrait the list already drew, or a local
    // asset) can finish before this handler is attached. The `load` event
    // will not fire again, so the placeholder would spin forever over an
    // image that is on screen. `complete` also covers a failed load, which is
    // settled for the same reason the error handler is.
    if (ref.current?.complete) setLoaded(true);
  }, [props.src]);

  const className =
    `sdl-detail-image${loaded ? "" : " is-pending"}` +
    (props.className ? ` ${props.className}` : "");

  return (
    <>
      <img
        ref={ref}
        className={className}
        src={props.src}
        alt={props.alt}
        onLoad={() => {
          setLoaded(true);
          fixWidth();
        }}
        // A broken image is a settled image: stop spinning, keep the box as
        // it renders rather than promising a picture that will not come.
        onError={() => setLoaded(true)}
      />
      {loaded ? null : (
        <span className="sdl-detail-image-spinner" role="status">
          <Spinner animation="border" />
          <span className="sr-only">{tn("loading.generic")}</span>
        </span>
      )}
    </>
  );
}
