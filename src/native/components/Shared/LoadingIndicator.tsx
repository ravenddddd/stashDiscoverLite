/**
 * Copied from Stash, ui/v2.5/src/components/Shared/LoadingIndicator.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * The panel native lists show in place of their content while a query runs:
 * a bordered spinner over the "Loading…" sentence. Adaptations: imports from
 * ./stash; the sentence is Stash's own `loading.generic`; a `className` hook
 * lets the plugin's state panel carry its `sdl-dp-state` marker on the block;
 * the `card` prop and its class are not copied.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
import { React, Spinner, useIntl } from "../../stash";

export function LoadingIndicator(props: {
  /** Overrides the sentence; `""` hides it and leaves the spinner. */
  message?: unknown;
  inline?: boolean;
  small?: boolean;
  className?: string;
}): unknown {
  const intl = useIntl();
  const text = intl.formatMessage({ id: "loading.generic" });
  const message = props.message ?? text;
  return (
    <div
      className={
        "LoadingIndicator" +
        (props.inline ? " inline" : "") +
        (props.small ? " small" : "") +
        (props.className ? ` ${props.className}` : "")
      }
    >
      <Spinner
        animation="border"
        role="status"
        size={props.small ? "sm" : undefined}
      >
        <span className="sr-only">{message}</span>
      </Spinner>
      {message !== "" ? (
        <h4 className="LoadingIndicator-message">{message}</h4>
      ) : null}
    </div>
  );
}
