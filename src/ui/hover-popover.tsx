/**
 * A hover-only popover, a 1:1 port of Stash's
 * `components/Shared/HoverPopover.tsx`.
 *
 * It uses the same react-bootstrap `Overlay`/`Popover` through `PluginApi`, the
 * same 200ms enter/leave delays, the same body container and placement
 * (`bottom` for card badges). Doing the positioning by hand put the panel in
 * the card's layout flow; Popper in a portal is what the native card uses.
 */
import { React } from "./react";

const ENTER_DELAY_MS = 200;
const LEAVE_DELAY_MS = 200;

type Component = (props: Record<string, unknown>) => unknown;
interface BootstrapLike {
  Overlay?: Component;
  Popover?: Component;
}

function bootstrap(): BootstrapLike | undefined {
  if (typeof window === "undefined") return undefined;
  return (
    window as Window & {
      PluginApi?: { libraries?: { Bootstrap?: BootstrapLike } };
    }
  ).PluginApi?.libraries?.Bootstrap;
}

export function HoverPopover(props: {
  className?: string;
  content: unknown;
  children: unknown;
  placement?: "top" | "bottom";
}): unknown {
  const [open, setOpen] = React.useState(false);
  const [trigger, setTrigger] = React.useState<HTMLElement | null>(null);
  const enterTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const leaveTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const popoverId = React.useRef(
    `sdr-hover-popover-${Math.random().toString(36).slice(2)}`
  );

  function enter(): void {
    if (leaveTimer.current) clearTimeout(leaveTimer.current);
    enterTimer.current = setTimeout(() => setOpen(true), ENTER_DELAY_MS);
  }

  function leave(): void {
    if (enterTimer.current) clearTimeout(enterTimer.current);
    leaveTimer.current = setTimeout(() => setOpen(false), LEAVE_DELAY_MS);
  }

  const libs = bootstrap();
  const Overlay = libs?.Overlay;
  const Popover = libs?.Popover;

  return (
    <>
      <div
        className={props.className}
        onMouseEnter={enter}
        onMouseLeave={leave}
        ref={setTrigger}
      >
        {props.children}
      </div>
      {trigger && Overlay && Popover
        ? React.createElement(
            Overlay,
            {
              show: open,
              placement: props.placement ?? "bottom",
              target: trigger,
              container: document.body,
            },
            React.createElement(
              Popover,
              {
                onMouseEnter: enter,
                onMouseLeave: leave,
                id: popoverId.current,
                className: "hover-popover-content",
              },
              props.content
            )
          )
        : null}
    </>
  );
}
