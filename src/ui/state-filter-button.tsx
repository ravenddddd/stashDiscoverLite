/**
 * The tri-state scene filter, as one cycling button.
 *
 * Each press moves normal → wanted → ignored → normal. The glyph and the
 * colour say which state is on screen — a plain eye for the normal list, a
 * star for wanted, a crossed eye for ignored — because one button cannot show
 * three options the way a menu can. The tooltip and the accessible name are
 * the state's own words, so the button never depends on the reader knowing
 * the cycle.
 */
import type { SceneStateFilter } from "@/config/scene-state";
import { nextSceneState } from "@/config/scene-state";
import { t } from "@/lib/i18n";
import {
  Button,
  faEye,
  faEyeSlash,
  faStar,
  Icon,
  OverlayTrigger,
  Tooltip,
} from "@/native/stash";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";

/** The glyph and colour each state wears, wherever the state is drawn. */
export const STATE_LOOK: Record<
  SceneStateFilter,
  { icon: unknown; variant: "secondary" | "primary" | "warning" }
> = {
  normal: { icon: faEye, variant: "secondary" },
  wanted: { icon: faStar, variant: "primary" },
  ignored: { icon: faEyeSlash, variant: "warning" },
};

export function StateFilterButton(props: {
  state: SceneStateFilter;
  /** The criterion holds a shape this button cannot draw; press applies it. */
  frozen?: boolean;
  onSelect(next: SceneStateFilter): void;
}): unknown {
  const look = STATE_LOOK[props.state];
  const label = t(`sdl.filter.scene.state.${props.state}`);
  return (
    <OverlayTrigger overlay={<Tooltip id="sdl-state-tooltip">{label}</Tooltip>}>
      <Button
        variant={look.variant}
        className={
          "sdl-toggle-btn" + (props.frozen ? " sdl-toggle-frozen" : "")
        }
        data-sdl-state-toggle={props.state}
        aria-label={label}
        onClick={() =>
          props.onSelect(
            props.frozen ? props.state : nextSceneState(props.state)
          )
        }
      >
        <Icon icon={look.icon} />
      </Button>
    </OverlayTrigger>
  );
}
