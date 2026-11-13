/**
 * The panel a list shows instead of its content: loading, error or empty.
 *
 * Copied from Stash's own panels — `LoadingIndicator` (a Bootstrap spinner
 * over a sentence) and `ErrorMessage` (a danger Alert with the warning icon) —
 * and shared by every film list in the plugin, so the injected tab, the
 * Discover page and the entity pages cannot drift apart again. The wrapper
 * keeps the `sdl-dp-state` hook the views and the E2E suite look for.
 */
import { t } from "@/lib/i18n";
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
import { React } from "@/ui/react";
import {
  Alert,
  AlertHeading,
  Button,
  Icon,
  Spinner,
  faWarning,
  useIntl,
} from "@/native/stash";

export type StateKind = "loading" | "error" | "empty" | null | undefined;

export function StatePanel(props: {
  kind: StateKind;
  message?: string | null;
  retry?: (() => void) | null;
  /** Extra actions (a way to open settings, import, clear the search). */
  children?: unknown;
}): unknown {
  // Stash's own sentence (`loading.generic`), not a second catalog; the
  // plugin's key only covers a host without react-intl.
  const intl = useIntl();
  if (props.kind === "loading") {
    const native = intl.formatMessage({ id: "loading.generic" });
    const fallback = t("dp.state.loading");
    const message =
      props.message || (native === "loading.generic" ? fallback : native);
    return (
      <div className="LoadingIndicator sdl-dp-state">
        <Spinner animation="border" role="status">
          <span className="sr-only">{message}</span>
        </Spinner>
        <h4 className="LoadingIndicator-message">{message}</h4>
      </div>
    );
  }
  if (props.kind === "error") {
    return (
      <div className="ErrorMessage-container sdl-dp-state">
        <Alert variant="danger" className="ErrorMessage">
          <AlertHeading className="ErrorMessage-header">
            <Icon icon={faWarning} />
            {props.message || t("dp.state.error")}
          </AlertHeading>
          {props.retry || props.children ? (
            <div>
              {props.retry ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => props.retry?.()}
                >
                  {t("dp.state.retry")}
                </Button>
              ) : null}
              {props.children}
            </div>
          ) : null}
        </Alert>
      </div>
    );
  }
  return (
    <div className="sdl-dp-state">
      <div>{props.message || t("dp.state.empty")}</div>
      {props.children ? <div>{props.children}</div> : null}
    </div>
  );
}
