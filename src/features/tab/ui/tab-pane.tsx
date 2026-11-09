/**
 * The whole tab pane, as one React tree.
 *
 * The renderer publishes to the state stores and this tree renders them in
 * order — toolbar, result index, one compact notice strip, grid, pager. There
 * are no fallback panels: the tab is a view over the synced catalog, so an
 * entity with nothing in it looks like native Stash with an empty result set.
 * The one page that is not a result set — an entity with no usable source — is
 * explained in the strip instead, because an empty grid would not say why.
 */
import { t } from "@/lib/i18n";
import { Button } from "@/native/stash";
import { LoadingIndicator } from "@/native/LoadingIndicator";
import { getReactDOMClient, hasReact, React } from "@/ui/react";
import { SceneList } from "@/ui/scene-list";
import { retryLoad, setIgnoredShown } from "../controller";
import { sessionState as _state } from "../state/session";
import { useTabView } from "../state/tab-view";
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
  kind: "primary" | "secondary";
  onClick: () => void;
}): unknown {
  return (
    <Button variant={props.kind} size="sm" onClick={props.onClick}>
      {props.label}
    </Button>
  );
}

/**
 * The one compact strip above the grid: a catalog-read failure, the reason a
 * read has nothing to ask for, and the ignore toggle when rows are being
 * hidden (otherwise they could not be brought back).
 */
function ContentHeader(): unknown {
  // Re-render on every publish; the fields come straight from sessionState.
  const view = useTabView((state) => state);

  const hiddenIgnored = _state.showIgnored ? 0 : _state.hiddenIgnored;
  if (
    !view.errorText &&
    !view.sourceNotice &&
    !_state.showIgnored &&
    hiddenIgnored === 0
  ) {
    return null;
  }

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

      {/* An explanation, not a failure: the page's own colours, no retry. */}
      {!view.errorText && view.sourceNotice ? (
        <div className="sdr-notice-bar sdr-notice-bar--muted">
          <span className="sdr-notice-text">{view.sourceNotice}</span>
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
    <SceneList
      toolbar={<TabToolbar />}
      index={<TabFooter part="index" />}
      notice={<ContentHeader />}
      pager={<TabFooter part="pager" />}
    >
      <TabContent />
    </SceneList>
  );
}

/**
 * The grid, or Stash's loading panel while a page is read — native's
 * `PagedList` swaps its content for `LoadingIndicator` the same way, and
 * hides the index with it.
 */
function TabContent(): unknown {
  const loading = useTabView((view) => view.footer.loading);
  return loading ? <LoadingIndicator /> : <SceneGrid />;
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
