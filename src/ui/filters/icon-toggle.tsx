/**
 * One icon-only switch, in the shape every filter row draws it.
 *
 * The pressed state is the button's fill, the accessible name is the switch's
 * own words and the tooltip says the same. `frozen` marks a criterion the
 * switch cannot draw (another criterion type holds a shape these options do
 * not): a press then applies the current value instead of turning it into a
 * second one. A disabled switch keeps its tooltip: checked on a live instance,
 * a hovered disabled button still opens it.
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
  /** The fill: primary for the side the switch emphasises, secondary for the quiet side. */
  variant: "primary" | "secondary" | "warning";
  /** The button size, when the row draws compact controls. */
  size?: "sm";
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
  /** Right-click handler; prevents the browser menu when provided. */
  onContextMenu?(): void;
  onClick?(): void;
}): unknown {
  const button = (
    <Button
      variant={props.variant}
      size={props.size}
      className={props.frozen ? "sdl-toggle-frozen" : undefined}
      {...(props.dataAttr ? { [props.dataAttr]: props.dataValue ?? "" } : {})}
      aria-pressed={props.pressed}
      aria-label={props.label}
      disabled={props.disabled}
      onContextMenu={(event: { preventDefault(): void }) => {
        if (!props.onContextMenu) return;
        event.preventDefault();
        props.onContextMenu();
      }}
      onClick={props.onClick}
    >
      <Icon icon={props.icon} />
    </Button>
  );
  return (
    <Tip label={props.label} placement={props.placement}>
      {button}
    </Tip>
  );
}
