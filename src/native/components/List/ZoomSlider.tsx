/**
 * Copied from Stash, ui/v2.5/src/components/List/ZoomSlider.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ./stash; the React namespace is used for hooks.
 * The zoom keybinds are mount-scoped and unbind only their own handlers:
 * upstream's effect has no dependency array and calls `Mousetrap.unbind`
 * without a callback, which removes every `+`/`-` handler in the host on
 * each render and unmount, other plugins' included.
 */
import { FormControl, Mousetrap, React } from "../../stash";

const minZoom = 0;
const maxZoom = 3;

export function useZoomKeybinds(props: {
  zoomIndex: number | undefined;
  onChangeZoom: (value: number) => void;
}): void {
  const { zoomIndex, onChangeZoom } = props;
  // The handlers are bound once and read the current values through refs, so
  // a render never rebinds (or unbinds) another surface's shortcuts.
  const zoomRef = React.useRef(zoomIndex);
  zoomRef.current = zoomIndex;
  const changeRef = React.useRef(onChangeZoom);
  changeRef.current = onChangeZoom;

  React.useEffect(() => {
    const zoomIn = (): void => {
      const current = zoomRef.current;
      if (current !== undefined && current < maxZoom) {
        changeRef.current(current + 1);
      }
    };
    const zoomOut = (): void => {
      const current = zoomRef.current;
      if (current !== undefined && current > minZoom) {
        changeRef.current(current - 1);
      }
    };
    Mousetrap.bind("+", zoomIn);
    Mousetrap.bind("-", zoomOut);

    return () => {
      Mousetrap.unbind("+", zoomIn);
      Mousetrap.unbind("-", zoomOut);
    };
  }, []);
}

export function ZoomSelect(props: {
  zoomIndex: number;
  onChangeZoom: (value: number) => void;
}): unknown {
  return (
    <FormControl
      className="zoom-slider"
      type="range"
      min={minZoom}
      max={maxZoom}
      value={props.zoomIndex}
      onChange={(event: {
        currentTarget: { value: string };
        preventDefault(): void;
        stopPropagation(): void;
      }) => {
        props.onChangeZoom(Number.parseInt(event.currentTarget.value, 10));
        event.preventDefault();
        event.stopPropagation();
      }}
    />
  );
}
