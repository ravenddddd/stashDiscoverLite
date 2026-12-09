/**
 * One icon-only switch, in the shape every filter row draws it.
 *
 * The pressed state is the button's fill, the accessible name is the switch's
 * own words and the tooltip says the same. `frozen` marks a criterion the
 * switch cannot draw (another criterion type holds a shape these options do
 * not): a press then applies the current value instead of turning it into a
 * second one. A disabled switch is wrapped in a span, because a disabled
 * Bootstrap button swallows pointer events and the tooltip would never show.
 *
 * The tooltip is `ui/tip`, so a touch screen gets the `title` fallback the
 * cards already have.
 */
import { Button, Icon } from "@/native/stash";
import { Tip } from "@/ui/tip";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";

export function IconToggle(props: {
  icon: unknown;
  label: string;
  /** The fill: primary for an on switch, secondary for off. */
  variant: "primary" | "secondary" | "warning";
  /** The switch's on/off, for assistive tech; omitted for a cycling control. */
  pressed?: boolean;
  /** The criterion is not a shape this switch can draw; press applies it. */
  frozen?: boolean;
  /** Drawn on and inert (a fact of the list, not a choice). */
  disabled?: boolean;
  /** A stable hook for the stylesheet and the E2E suite. */
  dataAttr?: string;
  /** The attribute's value; empty for a plain switch. */
  dataValue?: string;
  placement?: "top" | "bottom";
  onClick?(): void;
}): unknown {
  const button = (
    <Button
      variant={props.variant}
      className={"sdl-toggle-btn" + (props.frozen ? " sdl-toggle-frozen" : "")}
      {...(props.dataAttr ? { [props.dataAttr]: props.dataValue ?? "" } : {})}
      aria-pressed={props.pressed}
      aria-label={props.label}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <Icon icon={props.icon} />
    </Button>
  );
  return (
    <Tip label={props.label} placement={props.placement}>
      {props.disabled ? (
        <span className="sdl-locked-toggle">{button}</span>
      ) : (
        button
      )}
    </Tip>
  );
}
