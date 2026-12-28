/**
 * The two buttons that set an entity's state, as one presentational pair.
 *
 * Used on Stash's own entity page (mounted into the title row by
 * `features/entity/native-pages.ts`) and on the Discover entity page
 * (rendered by the panels), so the two surfaces cannot drift apart. The caller
 * owns the state and the write; this only draws it.
 *
 * With no state both buttons are dimmed; pressing one fills it and the other
 * is not drawn at all, so "subscribed" and "ignored" can never both look true.
 * Pressing the filled one clears the state (back to neither).
 */
import { t } from "@/lib/i18n";
import { Button, entityStateIcon, Icon } from "@/native/stash";
import { React } from "@/ui/react";
import type { EntityState } from "./api";

/** How the pair is drawn: icon-only in a title row, or with labels in an action row. */
export type EntityStateVariant = "icons" | "labelled";

function button(
  icon: unknown,
  active: boolean,
  label: string,
  onClick: () => void,
  variant: EntityStateVariant
): unknown {
  const labelled = variant === "labelled";
  return React.createElement(
    Button,
    {
      className: labelled
        ? "sdl-state-btn-labelled"
        : `minimal sdl-state-btn${active ? " is-on" : " is-off"}`,
      variant: "secondary",
      title: label,
      "aria-label": label,
      "aria-pressed": active,
      onClick: (event: Event) => {
        event.preventDefault();
        // Stash's organized button is swapped for a spinner while it saves, so
        // it comes back unfocused. Ours stays mounted, and Bootstrap keeps the
        // focus ring and background on it until something else takes focus —
        // so it lets go itself, which is what the click looks like next door.
        (event.currentTarget as HTMLElement | null)?.blur();
        onClick();
      },
    },
    React.createElement(Icon, { icon }),
    labelled ? label : null
  );
}

export function EntityStateButtons(props: {
  state: EntityState | null;
  onSet(next: EntityState | null): void;
  /** `icons` for a title row, `labelled` for an action row. */
  variant?: EntityStateVariant;
}): unknown {
  const variant = props.variant ?? "icons";
  const subscribed = props.state === "subscribed";
  const ignored = props.state === "ignored";
  return React.createElement(
    React.Fragment,
    null,
    ignored
      ? null
      : button(
          entityStateIcon("subscribed"),
          subscribed,
          subscribed
            ? t("sdl.subscription.subscribed")
            : t("sdl.subscription.subscribe"),
          () => props.onSet(subscribed ? null : "subscribed"),
          variant
        ),
    subscribed
      ? null
      : button(
          entityStateIcon("ignored"),
          ignored,
          ignored
            ? t("sdl.subscription.ignored")
            : t("sdl.subscription.ignore"),
          () => props.onSet(ignored ? null : "ignored"),
          variant
        )
  );
}
