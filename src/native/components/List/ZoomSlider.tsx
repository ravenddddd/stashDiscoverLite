/**
 * Copied from Stash, ui/v2.5/src/components/List/ZoomSlider.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ./stash; the React namespace is used for hooks.
 */
import { FormControl, Mousetrap, React } from "../../stash";

const minZoom = 0;
const maxZoom = 3;

export function useZoomKeybinds(props: {
  zoomIndex: number | undefined;
  onChangeZoom: (value: number) => void;
}): void {
  const { zoomIndex, onChangeZoom } = props;
  React.useEffect(() => {
    Mousetrap.bind("+", () => {
      if (zoomIndex !== undefined && zoomIndex < maxZoom) {
        onChangeZoom(zoomIndex + 1);
      }
    });
    Mousetrap.bind("-", () => {
      if (zoomIndex !== undefined && zoomIndex > minZoom) {
        onChangeZoom(zoomIndex - 1);
      }
    });

    return () => {
      Mousetrap.unbind("+");
      Mousetrap.unbind("-");
    };
  });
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
