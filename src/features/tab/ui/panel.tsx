/**
 * Every fallback panel.
 *
 * The markup keeps the `sdr-panel` classes the stylesheet and the existing
 * selectors expect; the strings come from the catalogs. The inline lookup block
 * is still DOM and is rebuilt into a slot inside the panel — the revision in
 * the store makes React re-run that effect whenever the renderer publishes.
 */
import { boxErrText } from "../../../lib/errors";
import { t } from "../../../lib/i18n";
import {
  getTabPanel,
  getTabPanelHandlers,
  subscribeTabPanel,
  type PanelSource,
  type TabPanelState,
} from "../state/tab-panel";
import { Icon } from "../../../ui/icons";
import { React, getReactDOMClient, hasReact } from "../../../ui/react";

const FIND_PANELS = new Set(["no-ids", "empty", "no-match", "ignored-hidden"]);

function variant(kind: string): string {
  if (kind === "loading" || kind === "idle") return "loading";
  if (kind === "net-fail" || kind === "no-box" || kind === "no-ids") {
    return "warn";
  }
  if (kind === "fatal") return "danger";
  return "neutral";
}

function titleOf(state: TabPanelState): string {
  switch (state.kind) {
    case "net-fail":
      return t("panel.netFail.title");
    case "no-box":
      return t("panel.noBox.title");
    case "no-ids":
      return t("panel.noIds.title");
    case "empty":
      return state.droppedByWindow > 0
        ? t("panel.empty.titleWindow")
        : t("panel.empty.titleNone");
    case "ignored-hidden":
      return state.searching
        ? t("panel.noMatch.title")
        : t("panel.ignoredHidden.title");
    case "no-match":
      return t("panel.noMatch.title");
    case "fatal":
      return t("panel.fatal.title");
    default:
      return t("panel.loading.title");
  }
}

function SourceList({ sources }: { sources: PanelSource[] }): unknown {
  if (!sources.length) return null;
  return (
    <div className="sdr-src-list">
      {sources.map((source) => (
        <div className="sdr-src-row" key={source.name}>
          <span className={`sdr-src-dot sdr-src-dot--${source.dotKind}`} />
          <span className="sdr-src-name">{source.name}</span>
          <span
            className={
              "sdr-src-status" + (source.warn ? " sdr-src-status--warn" : "")
            }
          >
            {source.status}
          </span>
        </div>
      ))}
    </div>
  );
}

function PanelButton(props: {
  label: string;
  kind: string;
  title?: string;
  icon?: string;
  onClick: () => void;
}): unknown {
  return (
    <button
      type="button"
      className={`sdr-btn sdr-btn-${props.kind || "secondary"} sdr-btn-lg`}
      title={props.title}
      onClick={props.onClick}
    >
      {props.label}
      {props.icon ? (
        <span className="sdr-btn-icon">
          <Icon name={props.icon} />
        </span>
      ) : null}
    </button>
  );
}

function findEntryKind(kind: string): string {
  if (kind === "no-ids") return "primary";
  return "info";
}

export function TabPanel(): unknown {
  const state = React.useSyncExternalStore(
    subscribeTabPanel,
    getTabPanel,
    getTabPanel
  );
  const findSlot = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (state.findOpen && findSlot.current) {
      getTabPanelHandlers().renderFindBlock?.(findSlot.current);
    }
  }, [state.revision, state.findOpen, state.kind]);

  if (!state.visible) return null;

  const handlers = getTabPanelHandlers();
  const isWarn = variant(state.kind) === "warn";
  const iconName =
    state.kind === "fatal"
      ? "faCircleExclamation"
      : isWarn
        ? "faTriangleExclamation"
        : "faCircleInfo";

  const emptyLines: string[] = [];
  if (state.kind === "empty") {
    emptyLines.push(
      state.droppedByWindow > 0
        ? t("panel.empty.dropped", { count: state.droppedByWindow })
        : t("panel.empty.allOwned")
    );
    if (state.sources.length) emptyLines.push(t("panel.empty.partialFail"));
    if (state.preferredFallback) {
      emptyLines.push(
        t(
          state.entityType === "studio"
            ? "panel.empty.fallbackStudio"
            : "panel.empty.fallbackPerformer",
          { label: state.preferredLabel }
        )
      );
    }
  }

  const findEntry = state.showFindEntry ? (
    <PanelButton
      label={t("action.lookUp")}
      kind={findEntryKind(state.kind)}
      title={t("action.lookUpTitle")}
      onClick={() => handlers.onToggleFind?.()}
    />
  ) : null;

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
        <div className="sdr-panel-title">{titleOf(state)}</div>
      </div>

      <div className="sdr-panel-body">
        {state.kind === "loading" || state.kind === "idle" ? (
          <div>
            {state.progress ? (
              <div className="sdr-progress">
                <i />
              </div>
            ) : null}
            <SourceList sources={state.sources} />
          </div>
        ) : null}

        {state.kind === "net-fail" ? (
          <>
            <div className="sdr-panel-desc">{t("panel.netFail.desc")}</div>
            <SourceList sources={state.sources} />
          </>
        ) : null}

        {state.kind === "no-box" ? (
          <div className="sdr-panel-desc">{t("panel.noBox.desc")}</div>
        ) : null}

        {state.kind === "no-ids" ? (
          <>
            <div className="sdr-panel-desc">{t("panel.noIds.desc")}</div>
            <SourceList sources={state.sources} />
            {state.editWatching ? (
              <div className="sdr-find-note">
                <div className="sdr-spinner sdr-spinner-sm" />
                <span>{t("panel.noIds.watching")}</span>
              </div>
            ) : null}
            {state.editWatchMissing ? (
              <div className="sdr-find-note sdr-find-note--error">
                <span>{t("panel.noIds.noEditButton")}</span>
              </div>
            ) : null}
          </>
        ) : null}

        {state.kind === "empty" ? (
          <>
            <div className="sdr-panel-desc">{emptyLines.join(" ")}</div>
            <SourceList sources={state.sources} />
          </>
        ) : null}

        {state.kind === "ignored-hidden" ? (
          <div className="sdr-panel-desc">
            {state.searching
              ? t("panel.ignoredHidden.search", { count: state.ignoredCount })
              : t("panel.ignoredHidden.all", { count: state.ignoredCount })}
          </div>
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

      {state.kind === "net-fail" || state.kind === "no-box" ? (
        <div className="sdr-actions">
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
        </div>
      ) : null}

      {state.kind === "fatal" ? (
        <div className="sdr-actions">
          <PanelButton
            label={t("action.retry")}
            kind="primary"
            onClick={() => handlers.onRetry?.()}
          />
        </div>
      ) : null}

      {state.kind === "no-ids" ? (
        <div className="sdr-actions">
          {findEntry}
          <PanelButton
            label={t("action.openEditPanel")}
            kind="secondary"
            onClick={() => handlers.onOpenEditor?.()}
          />
          <PanelButton
            label={t("action.retry")}
            kind="secondary"
            onClick={() => handlers.onRetry?.()}
          />
        </div>
      ) : null}

      {state.kind === "empty" ? (
        <div className="sdr-actions">
          {state.sourceButtons.map((box) => (
            <PanelButton
              key={box.endpoint}
              label={box.name}
              kind={box.primary ? "primary" : "secondary"}
              title={t("panel.empty.openOnSourceTitle")}
              icon="faArrowUpRightFromSquare"
              onClick={() => handlers.onOpenBox?.(box.endpoint)}
            />
          ))}
          {state.droppedByWindow > 0 ? (
            <PanelButton
              label={t("action.unlimited")}
              kind="primary"
              title={t("action.unlimitedTitle")}
              onClick={() => handlers.onRelaxWindow?.()}
            />
          ) : null}
          <PanelButton
            label={t("action.retry")}
            kind="secondary"
            onClick={() => handlers.onRetry?.()}
          />
          {findEntry}
        </div>
      ) : null}

      {state.kind === "ignored-hidden" ? (
        <div className="sdr-actions">
          <PanelButton
            label={
              state.searching
                ? t("action.showAllIgnored")
                : t("action.showIgnored")
            }
            kind="primary"
            title={t("action.showIgnoredTitle")}
            onClick={() => handlers.onShowIgnored?.()}
          />
          {findEntry}
        </div>
      ) : null}

      {state.kind === "no-match" ? (
        <div className="sdr-actions">
          <PanelButton
            label={t("action.clearSearch")}
            kind="primary"
            onClick={() => handlers.onClearSearch?.()}
          />
          {findEntry}
        </div>
      ) : null}

      {state.findOpen && FIND_PANELS.has(state.kind) ? (
        <div className="sdr-find-slot" ref={findSlot} />
      ) : null}
    </div>
  );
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

/** The failure text for a source row, kept close to the component. */
export function sourceFailure(kind: string): string {
  return t("panel.source.failed") + boxErrText(kind);
}
