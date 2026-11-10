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
import { IgnoredNotice } from "@/features/entity/ignored-notice";
import { useEntityState } from "@/features/entity/use-entity-state";
import { t } from "@/lib/i18n";
import { appUrl } from "@/lib/url";
import { Button } from "@/native/stash";
import { getReactDOMClient, hasReact, React } from "@/ui/react";
import { SceneListView } from "@/ui/scene-list";
import { registerListPager } from "@/ui/list-pager";
import { goToPage, retryLoad } from "../controller";
import { sessionState as _state } from "../state/session";
import { useTabView } from "../state/tab-view";
import { tabListTurn } from "./list-turn";
import { SceneGrid } from "./scene-card";
import { TabToolbar } from "./toolbar";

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
 * The one compact strip above the grid: a catalog-read failure.
 *
 * The count of hidden rows used to sit here as well; the toolbar's tri-state
 * filter now says what the view leaves out, and a second number saying it was
 * redundant.
 */
function ContentHeader(): unknown {
  // Re-render on every publish; the fields come straight from sessionState.
  const view = useTabView((state) => state);

  if (!view.errorText) return null;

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
  // An ignored entity has no list to show: the state is what took its scenes
  // out of every Discover list, this tab included. Drawn first, because it
  // answers "why is this empty" before any read can.
  const entityState = useEntityState(_state.entityType, _state.performerId);
  const notice = useTabView((view) => view.sourceNotice);
  const hint = useTabView((view) => view.sourceNoticeHint);
  const footer = useTabView((view) => view.footer);
  // Hooks stay unconditional: the notice below returns before the chrome.
  const gridRef = React.useRef<HTMLDivElement | null>(null);
  if (entityState.state === "ignored") {
    return <IgnoredNotice onRestore={() => entityState.set(null)} />;
  }
  if (notice) return <SourceNotice title={notice} hint={hint} />;

  // Native's "matched X of Y" line, drawn under the index while a search is
  // on. The search only unlocks once the whole list is stored, which is what
  // `searching` reports.
  const byline = footer.searching
    ? t("tab.footer.matched", {
        matched: footer.total,
        found: footer.discovered,
      })
    : "";

  // The scene dialog's page edges. The pane registers with the same registry
  // the Discover page's lists use (`ui/list-pager`), so the dialog no longer
  // has to know which host it was opened on.
  const turn = tabListTurn();

  return (
    <SceneListView
      toolbar={<TabToolbar />}
      notice={<ContentHeader />}
      page={footer.page}
      perPage={footer.perPage}
      total={footer.total}
      jumpPages={footer.knownPages}
      loading={footer.loading}
      byline={byline}
      onPage={(page) => void goToPage(page)}
      gridRef={gridRef}
      turn={turn}
      registerPager={registerListPager}
    >
      <SceneGrid gridRef={gridRef} />
    </SceneListView>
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
