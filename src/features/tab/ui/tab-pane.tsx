/**
 * The whole tab pane, as one React tree.
 *
 * The renderer publishes to the state stores and this tree renders them in
 * order — toolbar, result index, one compact notice strip, grid, pager. There
 * are no fallback panels: the tab is a view over the synced catalog, so an
 * entity with nothing in it looks like native Stash with an empty result set.
 */
import { t } from "@/lib/i18n";
import { getReactDOMClient, hasReact, React } from "@/ui/react";
import { hiddenIgnoredCount } from "../data/sources";
import { retryLoad, setIgnoredShown } from "../controller";
import { sessionState as _state } from "../state/session";
import { getTabView, subscribeTabView } from "../state/tab-view";
import { TabFooter } from "./footer";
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
 * The one compact strip above the grid: a catalog-read failure, and the ignore
 * toggle when rows are being hidden (otherwise they could not be brought
 * back).
 */
function ContentHeader(): unknown {
  // Re-render on every publish; the fields come straight from sessionState.
  const view = React.useSyncExternalStore(
    subscribeTabView,
    getTabView,
    getTabView
  );

  const hiddenIgnored = _state.showIgnored ? 0 : hiddenIgnoredCount();
  if (!view.errorText && !_state.showIgnored && hiddenIgnored === 0)
    return null;

  return (
    <>
      {view.errorText ? (
        <div className="sdr-notice-bar">
          <span className="sdr-notice-text">{view.errorText}</span>
          <SmallButton
            kind="secondary"
            label={t("tab.partial.retry")}
            onClick={retryLoad}
          />
        </div>
      ) : null}

      {_state.showIgnored || hiddenIgnored > 0 ? (
        <div className="sdr-window-row">
          <div className="sdr-window-group">
            <Chip
              text={
                _state.showIgnored
                  ? t("tab.ignored.shown")
                  : t("tab.ignored.hidden", { count: hiddenIgnored })
              }
            />
            <SmallButton
              kind="secondary"
              label={
                _state.showIgnored
                  ? t("tab.ignored.hide")
                  : t("tab.ignored.show")
              }
              onClick={() => setIgnoredShown(!_state.showIgnored)}
            />
          </div>
        </div>
      ) : null}
    </>
  );
}

export function TabPane(): unknown {
  return (
    <>
      <TabToolbar />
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
