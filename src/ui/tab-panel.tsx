/**
 * Loading, unreachable, no-box, no-match and fatal panels.
 *
 * The markup keeps the `sdr-panel` classes the stylesheet and the existing
 * selectors expect; the strings come from the catalogs. The three panels that
 * host the inline lookup stay with the DOM renderer for now.
 */
import { boxErrText } from "../lib/errors";
import { t } from "../lib/i18n";
import {
  getTabPanel,
  getTabPanelHandlers,
  subscribeTabPanel,
} from "../state/tab-panel";
import { Icon } from "./icons";
import { React, getReactDOMClient, hasReact } from "./react";

function variant(kind: string): string {
  if (kind === "loading" || kind === "idle") return "loading";
  if (kind === "net-fail" || kind === "no-box") return "warn";
  if (kind === "fatal") return "danger";
  return "neutral";
}

function title(kind: string): string {
  switch (kind) {
    case "net-fail":
      return t("panel.netFail.title");
    case "no-box":
      return t("panel.noBox.title");
    case "no-match":
      return t("panel.noMatch.title");
    case "fatal":
      return t("panel.fatal.title");
    default:
      return t("panel.loading.title");
  }
}

function PanelButton(props: {
  label: string;
  kind: "primary" | "secondary";
  onClick: () => void;
  title?: string;
}): unknown {
  return (
    <button
      type="button"
      className={`sdr-btn sdr-btn-${props.kind} sdr-btn-lg`}
      title={props.title}
      onClick={props.onClick}
    >
      {props.label}
    </button>
  );
}

export function TabPanel(): unknown {
  const state = React.useSyncExternalStore(
    subscribeTabPanel,
    getTabPanel,
    getTabPanel
  );
  if (!state.visible) return null;

  const handlers = getTabPanelHandlers();
  const isWarn = variant(state.kind) === "warn";
  const hasActions =
    state.kind === "net-fail" ||
    state.kind === "no-box" ||
    state.kind === "fatal" ||
    state.kind === "no-match";
  const iconName =
    state.kind === "fatal"
      ? "faCircleExclamation"
      : isWarn
        ? "faTriangleExclamation"
        : "faCircleInfo";

  return (
    <div className={`sdr-panel sdr-panel--${variant(state.kind)}`}>
      <div className="sdr-panel-head">
        {state.kind === "loading" || state.kind === "idle" ? (
          <div className="sdr-spinner sdr-spinner-sm" />
        ) : (
          <span
            className={`sdr-panel-icon sdr-panel-icon--${
              state.kind === "fatal" ? "danger" : isWarn ? "warn" : "info"
            }`}
          >
            <Icon name={iconName} />
          </span>
        )}
        <div className="sdr-panel-title">{title(state.kind)}</div>
      </div>

      <div className="sdr-panel-body">
        {state.kind === "loading" || state.kind === "idle" ? (
          <div>
            {state.progress ? (
              <div className="sdr-progress">
                <i />
              </div>
            ) : null}
            {state.sources.length ? (
              <div className="sdr-src-list">
                {state.sources.map((source) => (
                  <div className="sdr-src-row" key={source.name}>
                    <span
                      className={`sdr-src-dot sdr-src-dot--${source.dotKind}`}
                    />
                    <span className="sdr-src-name">{source.name}</span>
                    <span
                      className={
                        "sdr-src-status" +
                        (source.warn ? " sdr-src-status--warn" : "")
                      }
                    >
                      {source.status}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {state.kind === "net-fail" ? (
          <>
            <div className="sdr-panel-desc">{t("panel.netFail.desc")}</div>
            {state.sources.length ? (
              <div className="sdr-src-list">
                {state.sources.map((source) => (
                  <div className="sdr-src-row" key={source.name}>
                    <span
                      className={`sdr-src-dot sdr-src-dot--${source.dotKind}`}
                    />
                    <span className="sdr-src-name">{source.name}</span>
                    <span className="sdr-src-status sdr-src-status--warn">
                      {source.status}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
          </>
        ) : null}

        {state.kind === "no-box" ? (
          <div className="sdr-panel-desc">{t("panel.noBox.desc")}</div>
        ) : null}

        {state.kind === "no-match" ? (
          <div className="sdr-panel-desc">
            {t("panel.noMatch.desc", { count: state.foundCount })}
          </div>
        ) : null}

        {state.kind === "fatal" ? (
          <div className="sdr-panel-desc">
            {state.errorText || t("panel.unknownError")}
          </div>
        ) : null}
      </div>

      {hasActions ? (
        <div className="sdr-actions">
          {state.kind === "net-fail" || state.kind === "no-box" ? (
            <>
              <PanelButton
                label={t("action.retry")}
                kind="primary"
                onClick={() => handlers.onRetry?.()}
              />
              <PanelButton
                label={t("action.openSettings")}
                kind="secondary"
                onClick={() => handlers.onOpenSettings?.()}
              />
            </>
          ) : null}
          {state.kind === "fatal" ? (
            <PanelButton
              label={t("action.retry")}
              kind="primary"
              onClick={() => handlers.onRetry?.()}
            />
          ) : null}
          {state.kind === "no-match" ? (
            <PanelButton
              label={t("action.clearSearch")}
              kind="primary"
              onClick={() => handlers.onClearSearch?.()}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** The failure text for a source row, kept close to the component. */
export function sourceFailure(kind: string): string {
  return t("panel.source.failed") + boxErrText(kind);
}

interface Root {
  render(node: unknown): void;
  unmount(): void;
}

let root: Root | null = null;

export function mountTabPanel(container: Element): void {
  unmountTabPanel();
  const client = getReactDOMClient();
  if (!client || !hasReact()) return;
  root = client.createRoot(container);
  root.render(React.createElement(TabPanel, null));
}

export function unmountTabPanel(): void {
  if (!root) return;
  root.unmount();
  root = null;
}
