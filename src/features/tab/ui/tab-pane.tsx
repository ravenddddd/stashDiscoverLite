/**
 * The whole tab pane, as one React tree.
 *
 * The renderer no longer creates six hosts and clears a DOM strip between
 * them: it publishes to the state stores, and this tree renders them in order —
 * toolbar, fallback panel, result index, content header, grid, pager.
 */
import { t } from "@/lib/i18n";
import { getReactDOMClient, hasReact, React } from "@/ui/react";
import { failedSources } from "../data/sources";
import { boxErrText } from "@/lib/errors";
import { type IgnoredPerformerHit, findEntryVisible } from "../find";
import { currentViewState, sessionState as _state } from "../state/session";
import { getTabView, subscribeTabView } from "../state/tab-view";
import { setIgnoredShown, setWindowRelaxed, retryLoad } from "../actions";
import { FindBlock, FindEntryButton, IgnoredPerformerPane } from "./find-block";
import { TabFooter } from "./footer";
import { TabPanel } from "./panel";
import { SceneGrid } from "./scene-card";
import { TabToolbar } from "./toolbar";

function Chip(props: { text: string; title?: string }): unknown {
  return (
    <span className="sdr-chip sdr-chip--muted" title={props.title}>
      {props.text}
    </span>
  );
}

function SmallButton(props: {
  label: string;
  kind: string;
  onClick: () => void;
}): unknown {
  return (
    <button
      type="button"
      className={`sdr-btn sdr-btn-sm sdr-btn-${props.kind}`}
      onClick={props.onClick}
    >
      {props.label}
    </button>
  );
}

/**
 * The header above the cards: the relaxed-window / ignored / preferred-source
 * chips with their buttons, the inline lookup entry and block, and the
 * partial-failure notice.
 */
function ContentHeader(): unknown {
  // Re-render on every publish; the fields come straight from sessionState.
  React.useSyncExternalStore(
    subscribeTabView,
    () => getTabView().revision,
    () => getTabView().revision
  );

  if (currentViewState() !== "content") return null;

  const failures = failedSources();
  const hasMeta =
    _state.windowRelaxed || _state.preferredFallback || _state.showIgnored;

  return (
    <>
      {hasMeta ? (
        <div className="sdr-window-row">
          {_state.windowRelaxed || _state.showIgnored ? (
            <div className="sdr-window-group">
              {_state.windowRelaxed ? (
                <>
                  <Chip text={t("tab.window.unlimited")} />
                  <SmallButton
                    kind="secondary"
                    label={t("tab.window.restore", {
                      recent: _state.cfgRecentDays,
                      preview: _state.cfgPreviewDays,
                    })}
                    onClick={() => setWindowRelaxed(false)}
                  />
                </>
              ) : null}
              {_state.showIgnored ? (
                <>
                  <Chip text={t("tab.ignored.shown")} />
                  <SmallButton
                    kind="secondary"
                    label={t("tab.ignored.hide")}
                    onClick={() => setIgnoredShown(false)}
                  />
                </>
              ) : null}
            </div>
          ) : null}

          {_state.preferredFallback ? (
            <div className="sdr-window-group">
              <Chip
                text={t("tab.preferred.fallback", {
                  label: _state.preferredBoxLabel,
                })}
                title={t("tab.preferred.fallback.title")}
              />
              {findEntryVisible("content") ? (
                <FindEntryButton size="sm" kind="secondary" />
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {hasMeta && _state.findOpen ? <FindBlock /> : null}

      {failures.length ? (
        <div className="sdr-notice-bar">
          <span className="sdr-notice-text">
            {failures
              .map((failure) =>
                t("tab.partial.failed", {
                  name: failure.name,
                  kind: boxErrText(failure.kind),
                })
              )
              .join(t("tab.partial.separator")) + t("tab.partial.suffix")}
          </span>
          <SmallButton
            kind="secondary"
            label={t("tab.partial.retry")}
            onClick={retryLoad}
          />
        </div>
      ) : null}
    </>
  );
}

export function TabPane(): unknown {
  const view = React.useSyncExternalStore(
    subscribeTabView,
    getTabView,
    getTabView
  );

  if (view.ignoredHit) {
    return (
      <IgnoredPerformerPane hit={view.ignoredHit as IgnoredPerformerHit} />
    );
  }

  return (
    <>
      <TabToolbar />
      <TabPanel />
      <div className="sdr-tab-index">
        <TabFooter part="index" />
      </div>
      <ContentHeader />
      <SceneGrid />
      <div className="sdr-tab-footer">
        <TabFooter part="pager" />
      </div>
    </>
  );
}

interface Root {
  render(node: unknown): void;
  unmount(): void;
}

let root: Root | null = null;

export function mountTabPane(container: Element): void {
  unmountTabPane();
  const client = getReactDOMClient();
  if (!client || !hasReact()) return;
  root = client.createRoot(container);
  root.render(React.createElement(TabPane, null));
}

export function unmountTabPane(): void {
  root?.unmount();
  root = null;
}
