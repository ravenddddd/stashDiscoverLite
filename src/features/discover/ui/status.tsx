/**
 * The small pieces every view shows: an empty / loading / error panel, the
 * card-prefetch estimate, the post-render row trim, and the words for a
 * source failure.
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
import { pageState } from "../state";

export type StateKind = "loading" | "error" | "empty" | null | undefined;

/**
 * The panel a view shows instead of its content, copied from Stash:
 * `LoadingIndicator` (a Bootstrap Spinner over a message) and `ErrorMessage`
 * (a danger Alert with the warning icon). The wrapper keeps the
 * `sdl-dp-state` hook the views and the E2E suite look for.
 */
export function StateBox(props: {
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

/**
 * How many cards to build before the row trim runs.
 *
 * Deliberately optimistic: the estimate uses the narrowest plausible card
 * (180px) so a layout that fits one more column does not end up one card short.
 * The real row count comes from `trimRows` after layout.
 */
export function prefetchLimit(rows: number): number {
  const width =
    pageState.refs.content?.clientWidth ??
    pageState.refs.page?.clientWidth ??
    1200;
  const columns = Math.max(1, Math.ceil(width / 180));
  return rows * columns + 2;
}

/** The batch progress line, or null when there is nothing to say. */
export function loadingText(): string | null {
  const progress = pageState.progress;
  if (!progress || !(progress.total > 1) || progress.done >= progress.total) {
    return null;
  }
  return t("dp.loading.batches", {
    done: progress.done,
    total: progress.total,
  });
}

/**
 * Why a source call failed, in words.
 *
 * The detail is always appended: it used to be added only for "HTTP xxx", which
 * left every other source failure as "Unknown error" — no use to the reader or
 * to a bug report.
 */
export function errText(error: unknown): string {
  const failure = error as { sdlKind?: string; message?: string } | null;
  if (!failure) return t("dp.error.unknown");
  if (failure.sdlKind === "no-box") return t("dp.error.noBox");
  const kind = failure.sdlKind || "unknown";
  let text = t(`dp.error.${kind}`);
  // An unknown kind falls back to the key's English text; guard against that.
  if (text === `dp.error.${kind}`) text = t("dp.error.unknown");
  let detail = String(failure.message || "").trim();
  if (detail && detail !== "unknown") {
    if (detail.length > 160) detail = `${detail.slice(0, 160)}…`;
    text += ` (${detail})`;
  }
  return text;
}
