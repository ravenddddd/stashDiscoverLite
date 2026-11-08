/**
 * Copied from Stash, ui/v2.5/src/components/Shared/LoadingIndicator.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * The panel native lists show in place of their content while a query runs:
 * a bordered spinner over the "Loading…" sentence. Adaptations: imports from
 * ./stash; the sentence is Stash's own `loading.generic`, with the plugin's
 * catalog as the fallback for a host that does not expose react-intl.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
import { t } from "@/lib/i18n";
import { React, Spinner, useIntl } from "./stash";

export function LoadingIndicator(props: {
  /** Overrides the sentence; `""` hides it and leaves the spinner. */
  message?: unknown;
  inline?: boolean;
  small?: boolean;
}): unknown {
  const intl = useIntl();
  const native = intl.formatMessage({ id: "loading.generic" });
  const fallback = t("dp.state.loading");
  const text = native === "loading.generic" ? fallback : native;
  const message = props.message ?? text;
  return (
    <div
      className={
        "LoadingIndicator" +
        (props.inline ? " inline" : "") +
        (props.small ? " small" : "")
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
