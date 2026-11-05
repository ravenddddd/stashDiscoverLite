/**
 * A hover-only popover, after Stash's `components/Shared/HoverPopover`.
 *
 * Native opens after 200ms and closes 200ms after the pointer leaves, so the
 * mouse can cross the gap from the badge onto the popover. The content is
 * display-only; clicks inside are swallowed so the scene modal never opens.
 *
 * It is positioned inside the card rather than portalled to the body: the card
 * is the only scroll context this needs, and a portal would have to re-create
 * Stash's popper layout.
 */
import { React } from "./react";

const ENTER_DELAY_MS = 200;
const LEAVE_DELAY_MS = 200;

export function HoverPopover(props: {
  className?: string;
  content: unknown;
  children: unknown;
}): unknown {
  const [open, setOpen] = React.useState(false);
  const enterTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const leaveTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  function enter(): void {
    if (leaveTimer.current) clearTimeout(leaveTimer.current);
    enterTimer.current = setTimeout(() => setOpen(true), ENTER_DELAY_MS);
  }

  function leave(): void {
    if (enterTimer.current) clearTimeout(enterTimer.current);
    leaveTimer.current = setTimeout(() => setOpen(false), LEAVE_DELAY_MS);
  }

  return (
    <div
      className={
        "sdr-hover-wrap" + (props.className ? ` ${props.className}` : "")
      }
      onMouseEnter={enter}
      onMouseLeave={leave}
      onClick={(event: { stopPropagation(): void }) => event.stopPropagation()}
    >
      {props.children}
      {open ? (
        <div className="popover hover-popover-content bs-popover-top show">
          <div className="arrow" />
          <div className="popover-body">{props.content}</div>
        </div>
      ) : null}
    </div>
  );
}
