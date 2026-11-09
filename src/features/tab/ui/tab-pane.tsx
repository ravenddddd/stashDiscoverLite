/**
 * The whole tab pane, as one React tree.
 *
 * The renderer publishes to the state stores and this tree renders them in
 * order — toolbar, result index, one compact notice strip, grid, pager. There
 * are no fallback panels: the tab is a view over the synced catalog, so an
 * entity with nothing in it looks like native Stash with an empty result set.
 * The one page that is not a result set — an entity with no usable source — is
 * explained in a centered note instead, because an empty grid would not say
 * why.
 */
import { DISCOVER_PATH } from "@/constants";
import { t } from "@/lib/i18n";
import { appUrl } from "@/lib/url";
import { Button } from "@/native/stash";
import { LoadingIndicator } from "@/native/LoadingIndicator";
import { getReactDOMClient, hasReact, React } from "@/ui/react";
import { SceneList } from "@/ui/scene-list";
import { retryLoad } from "../controller";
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
 * The one compact strip above the grid: a catalog-read failure, and the ignore
 * toggle when rows are being hidden (otherwise they could not be brought
 * back).
 */
function ContentHeader(): unknown {
  // Re-render on every publish; the fields come straight from sessionState.
  const view = useTabView((state) => state);

  // The count belongs to the normal view: the other two states are about one
  // list, and "ignored" shows those rows rather than hiding them.
  const hiddenIgnored =
    _state.sceneState === "normal" ? _state.hiddenIgnored : 0;
  if (!view.errorText && hiddenIgnored === 0) return null;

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

      {/* The toolbar's tri-state filter owns showing ignored rows now; the
          strip only says how many the current view left out. */}
      {hiddenIgnored > 0 ? (
        <div className="sdr-window-row">
          <div className="sdr-window-group">
            <Chip text={t("tab.ignored.hidden", { count: hiddenIgnored })} />
          </div>
        </div>
      ) : null}
    </>
  );
}

/**
 * The tab's one note when there is nothing it can ask for.
 *
 * No toolbar, no index, no grid: those describe a result set, and this is not
 * one. The note is a centered block with no surface of its own — the shape a
 * native detail page gives an empty section. The action is the way out:
 * Stash's own edit panel for an unlinked entity (the stash-box link is added
 * there), the plugin's settings view for a source the settings left disabled.
 */
function SourceNotice(props: { title: string; hint: string }): unknown {
  const unlinked = _state.entityLinks === 0;
  return (
    <div className="sdr-source-hint">
      <h4>{props.title}</h4>
      <p className="text-muted">{props.hint}</p>
      {unlinked ? (
        <Button
          variant="primary"
          onClick={() => {
            // Stash's own edit button (DetailsEditNavbar), which opens the
            // panel the link is added in.
            document.querySelector<HTMLButtonElement>("button.edit")?.click();
          }}
        >
          {t("tab.source.edit")}
        </Button>
      ) : (
        // The pane is its own React root, outside Stash's router: a plain
        // anchor is the one navigation it can offer.
        <a
          className="btn btn-primary"
          href={appUrl(`${DISCOVER_PATH}/settings`)}
        >
          {t("tab.source.openSettings")}
        </a>
      )}
    </div>
  );
}

export function TabPane(): unknown {
  const notice = useTabView((view) => view.sourceNotice);
  const hint = useTabView((view) => view.sourceNoticeHint);
  if (notice) return <SourceNotice title={notice} hint={hint} />;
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
