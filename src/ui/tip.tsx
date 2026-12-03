// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * A tooltip for a control whose label is an icon or a mark.
 *
 * Bootstrap tooltips answer hover and focus only. On a device without a fine
 * pointer neither is reliable — iOS never focuses a tapped button, and Android
 * shows the tooltip with no hover-out to dismiss it — so the wrapper builds an
 * overlay only where `(hover: hover) and (pointer: fine)` matches and falls
 * back to the plain `title` attribute everywhere else (including the test DOM,
 * which has no `matchMedia`). The accessible name still comes from the
 * caller's `aria-label`, never from the tooltip.
 */
import { OverlayTrigger, Tooltip } from "@/native/stash";
import { React } from "@/ui/react";

/** Whether this device points with a mouse or a trackpad. */
function hoverCapable(): boolean {
  try {
    return Boolean(
      window.matchMedia?.("(hover: hover) and (pointer: fine)")?.matches
    );
  } catch {
    return false;
  }
}

export function Tip(props: {
  label?: string;
  placement?: "top" | "bottom" | "left" | "right";
  /** Extra class on the Bootstrap tooltip, for per-tip layout. */
  tooltipClassName?: string;
  children: unknown;
}): unknown {
  const id = React.useId();
  if (!hoverCapable() || !props.children || !props.label) {
    return React.cloneElement(props.children as Record<string, unknown>, {
      title: props.label,
    });
  }
  return (
    <OverlayTrigger
      placement={props.placement ?? "top"}
      overlay={
        <Tooltip id={id} className={props.tooltipClassName}>
          {props.label}
        </Tooltip>
      }
    >
      {props.children}
    </OverlayTrigger>
  );
}
