/**
 * The panel a list shows instead of its content: loading, error or empty.
 *
 * Loading and error are Stash's own panels — `LoadingIndicator` and the
 * `ErrorMessage-container` / `ErrorMessage` pair — so they space and centre
 * themselves exactly like a native list's. The empty state has no native
 * counterpart (Stash draws nothing for an empty list), so it wears
 * `sdl-list-empty`, the class the stylesheet centres.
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
    return <LoadingIndicator message={props.message ?? undefined} />;
  }
  if (props.kind === "error") {
    return (
      <div className="ErrorMessage-container">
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
    <div className="sdl-list-empty">
      <div>{props.message || t("sdl.state.empty")}</div>
      {props.children ? <div>{props.children}</div> : null}
    </div>
  );
}
