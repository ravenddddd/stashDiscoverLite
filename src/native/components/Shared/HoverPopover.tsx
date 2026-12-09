/**
 * Copied from Stash, ui/v2.5/src/components/Shared/HoverPopover.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports come from ./stash; the React namespace is used for the
 * hooks; the unused WarningHoverPopover wrapper and the `PopoverCard` export
 * are left out. A caller may pass its own `target` ref, as upstream allows.
 */
import { Overlay, PatchComponent, Popover, React } from "../../stash";

const ENTER_DELAY = 200;
const LEAVE_DELAY = 200;

export interface IHoverPopover {
  enterDelay?: number;
  leaveDelay?: number;
  content: unknown;
  className?: string;
  placement?: "top" | "bottom";
  popperConfig?: unknown;
  onOpen?: () => void;
  onClose?: () => void;
  target?: { current: HTMLElement | null };
  children?: unknown;
}

export const HoverPopover = PatchComponent(
  "HoverPopover",
  ({
    enterDelay = ENTER_DELAY,
    leaveDelay = LEAVE_DELAY,
    content,
    children,
    className,
    placement = "top",
    popperConfig,
    onOpen,
    onClose,
    target,
  }: IHoverPopover) => {
    const [show, setShow] = React.useState(false);
    const [triggerElement, setTriggerElement] =
      React.useState<HTMLDivElement | null>(null);
    const enterTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const leaveTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const popoverId = React.useRef(
      `hover-popover-${Math.random().toString(36).slice(2)}`
    );

    const setTriggerRef = (element: HTMLDivElement | null) => {
      setTriggerElement(element);
    };

    const getOverlayTarget = () => target?.current ?? triggerElement;

    const handleMouseEnter = () => {
      if (leaveTimer.current) clearTimeout(leaveTimer.current);
      enterTimer.current = setTimeout(() => {
        setShow(true);
        onOpen?.();
      }, enterDelay);
    };

    const handleMouseLeave = () => {
      if (enterTimer.current) clearTimeout(enterTimer.current);
      leaveTimer.current = setTimeout(() => {
        setShow(false);
        onClose?.();
      }, leaveDelay);
    };

    React.useEffect(
      () => () => {
        if (enterTimer.current) clearTimeout(enterTimer.current);
        if (leaveTimer.current) clearTimeout(leaveTimer.current);
      },
      []
    );

    return (
      <>
        <div
          className={className}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          ref={setTriggerRef}
        >
          {children}
        </div>
        {getOverlayTarget() ? (
          <Overlay
            show={show}
            placement={placement}
            target={getOverlayTarget}
            container={document.body}
            popperConfig={popperConfig}
          >
            <Popover
              onMouseEnter={handleMouseEnter}
              onMouseLeave={handleMouseLeave}
              id={popoverId.current}
              className="hover-popover-content sdl-hover-popover"
            >
              {content}
            </Popover>
          </Overlay>
        ) : null}
      </>
    );
  }
);
