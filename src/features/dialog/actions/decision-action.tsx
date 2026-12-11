/**
 * The scene's decision actions: want and ignore.
 *
 * Either decision can change without its button being clicked — another
 * surface writes it — so both buttons read the current answer from the
 * controller's handlers and re-read on the decision event. Each is one two-press toggle wearing its own
 * words, glyph and colour.
 *
 * A confirmed press writes a decision; while that write is in flight both
 * buttons are disabled, so a second press cannot flip the mark again or
 * start the other action. A failed write rolls the mark back and the pair
 * becomes pressable again.
 *
 * The handlers come from the controller through the shared channel in
 * `handlers.ts`.
 */
import { DECISION_EVENT } from "@/lib/events";
import { t } from "@/lib/i18n";
import { Button, faEyeSlash, faStar, Icon } from "@/native/stash";
import { React } from "@/ui/react";
import { sceneActionHandlers } from "./handlers";

function ConfirmToggleButton(props: {
  className: string;
  iconClass: string;
  icon: unknown;
  /** The colour while the mark is set or the button is armed. */
  activeVariant: "primary" | "warning";
  activeLabel: string;
  confirmLabel: string;
  label: string;
  isActive(): boolean;
  /** The row's shared lock: true while either decision write is in flight. */
  pending: boolean;
  onPending(on: boolean): void;
  /** Starts the write; the returned promise holds the row's lock. */
  onToggle(): Promise<void> | undefined;
}): unknown {
  const [active, setActive] = React.useState(() => props.isActive());
  const [armed, setArmed] = React.useState(false);
  // A writer elsewhere changes the decision without this button's click;
  // re-read so the row never shows the previous scene's state.
  React.useEffect(() => {
    const sync = (): void => {
      setActive(props.isActive());
      setArmed(false);
    };
    window.addEventListener(DECISION_EVENT, sync);
    return () => window.removeEventListener(DECISION_EVENT, sync);
  }, []);

  React.useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed]);

  const toggle = (): void => {
    const result = props.onToggle();
    if (!result) return;
    props.onPending(true);
    void result.finally(() => props.onPending(false));
  };

  const label = active
    ? props.activeLabel
    : armed
      ? props.confirmLabel
      : props.label;

  return (
    <Button
      variant={active || armed ? props.activeVariant : "secondary"}
      className={props.className}
      data-armed={armed ? "1" : undefined}
      aria-pressed={active}
      aria-label={label}
      disabled={props.pending}
      onClick={() => {
        if (active) {
          setActive(false);
          toggle();
          return;
        }
        if (!armed) {
          setArmed(true);
          return;
        }
        setArmed(false);
        setActive(true);
        toggle();
      }}
    >
      <span className={props.iconClass}>
        <Icon icon={props.icon} />
      </span>
      <span>{label}</span>
    </Button>
  );
}

export function WantButton(props: {
  pending: boolean;
  onPending(on: boolean): void;
}): unknown {
  return (
    <ConfirmToggleButton
      className="sdl-want-btn"
      iconClass="sdl-dp-bico"
      icon={faStar}
      activeVariant="primary"
      activeLabel={t("sdl.decision.wanted")}
      confirmLabel={t("sdl.dialog.decision.want.confirm")}
      label={t("sdl.decision.want")}
      pending={props.pending}
      onPending={props.onPending}
      isActive={() => sceneActionHandlers()?.wanted() ?? false}
      onToggle={() => sceneActionHandlers()?.want()}
    />
  );
}

export function IgnoreButton(props: {
  pending: boolean;
  onPending(on: boolean): void;
}): unknown {
  return (
    <ConfirmToggleButton
      className="sdl-ban-btn"
      iconClass="sdl-dp-banico"
      icon={faEyeSlash}
      activeVariant="warning"
      activeLabel={t("sdl.decision.ignored")}
      confirmLabel={t("sdl.dialog.decision.ignore.confirm")}
      label={t("sdl.decision.ignore")}
      pending={props.pending}
      onPending={props.onPending}
      isActive={() => sceneActionHandlers()?.ignored() ?? false}
      onToggle={() => sceneActionHandlers()?.ignore()}
    />
  );
}
