/**
 * Copied from Stash, ui/v2.5/src/components/Shared/TruncatedText.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ./stash; cx replaced with a join; only the
 * block-level component is copied (the inline variant is unused here).
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
import {
  Overlay,
  PatchComponent,
  React,
  Tooltip,
  useDebounce,
} from "../../stash";

const CLASSNAME = "TruncatedText";
const CLASSNAME_TOOLTIP = `${CLASSNAME}-tooltip`;

export const TruncatedText = PatchComponent(
  "TruncatedText",
  (props: {
    text?: unknown;
    lineCount?: number;
    placement?: "top" | "bottom";
    delay?: number;
    className?: string;
  }) => {
    const {
      text,
      className,
      lineCount = 1,
      placement = "bottom",
      delay = 1000,
    } = props;
    const [showTooltip, setShowTooltip] = React.useState(false);
    const target = React.useRef<HTMLDivElement | null>(null);

    const startShowingTooltip = useDebounce(() => setShowTooltip(true), delay);

    if (!text) return null;

    const handleFocus = (element: HTMLElement) => {
      if (
        element.offsetWidth < element.scrollWidth ||
        element.offsetHeight + 10 < element.scrollHeight
      ) {
        startShowingTooltip();
      }
    };

    const handleBlur = () => {
      startShowingTooltip.cancel();
      setShowTooltip(false);
    };

    return (
      <div
        className={className ? `${CLASSNAME} ${className}` : CLASSNAME}
        style={{ WebkitLineClamp: lineCount }}
        ref={target}
        onMouseEnter={(event: { currentTarget: HTMLElement }) =>
          handleFocus(event.currentTarget)
        }
        onFocus={(event: { currentTarget: HTMLElement }) =>
          handleFocus(event.currentTarget)
        }
        onMouseLeave={handleBlur}
        onBlur={handleBlur}
      >
        {text}
        <Overlay
          target={target.current}
          show={showTooltip}
          placement={placement}
        >
          <Tooltip id={CLASSNAME} className={CLASSNAME_TOOLTIP}>
            {text}
          </Tooltip>
        </Overlay>
      </div>
    );
  }
);
