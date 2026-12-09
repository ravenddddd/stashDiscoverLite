/**
 * The panel a list shows instead of its content: loading, error or empty.
 *
 * Copied from Stash's own panels — `LoadingIndicator` (a Bootstrap spinner
 * over a sentence) and `ErrorMessage` (a danger Alert with the warning icon) —
 * and shared by every scene list in the plugin, so the injected tab, the
 * Discover page and the entity pages cannot drift apart again. The wrapper
 * keeps the `sdl-dp-state` hook the views and the E2E suite look for.
 */
import { t } from "@/lib/i18n";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";
import { Alert, AlertHeading, Button, Icon, faWarning } from "@/native/stash";
import { LoadingIndicator } from "@/native/components/Shared/LoadingIndicator";

export type StateKind = "loading" | "error" | "empty" | null | undefined;

export function StatePanel(props: {
  kind: StateKind;
  message?: string | null;
  retry?: (() => void) | null;
  /** Extra actions (a way to open settings, import, clear the search). */
  children?: unknown;
}): unknown {
  if (props.kind === "loading") {
    // The panel is the copied native component, so a wait looks the same here
    // as on Stash's own list pages. The wrapper keeps the hook the E2E suite
    // looks for.
    return (
      <div className="sdl-dp-state">
        <LoadingIndicator message={props.message ?? undefined} />
      </div>
    );
  }
  if (props.kind === "error") {
    return (
      <div className="ErrorMessage-container sdl-dp-state">
        <Alert variant="danger" className="ErrorMessage">
          <AlertHeading className="ErrorMessage-header">
            <Icon icon={faWarning} />
            {props.message || t("sdl.state.error")}
          </AlertHeading>
          {props.retry || props.children ? (
            <div>
              {props.retry ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => props.retry?.()}
                >
                  {t("sdl.state.retry")}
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
      <div>{props.message || t("sdl.state.empty")}</div>
      {props.children ? <div>{props.children}</div> : null}
    </div>
  );
}
