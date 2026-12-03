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
import { errText } from "@/lib/errors";
import { t } from "@/lib/i18n";
import { appUrl } from "@/lib/url";
import { Button } from "@/native/stash";
import { getReactDOMClient, hasReact, React } from "@/ui/react";
import { registerListPager } from "@/ui/scene-list/pager";
import { useSceneFilter } from "@/features/filter";
import { filterFromPage, filterNeedsCache } from "@/features/filter/host";
import { FilmListFilterOptions } from "@/native/filter/scene-options";
import { cacheOnlyForced } from "@/config/cache-preference";
import { tabSortImplied } from "../data/sources";
import {
  applySceneFilter,
  goToPage,
  loadMissingScenes,
  retryLoad,
} from "../controller";
import { SceneListView } from "@/ui/scene-list";
import { sessionState as _state } from "../state/session";
import { useTabView } from "../state/tab-view";
import { tabListTurn } from "./list-turn";
import { SceneGrid } from "./scene-card";
import { TabToolbar } from "./toolbar";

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
    <div className="sdl-source-hint">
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
  const errorText = useTabView((view) => view.errorText);
  const footer = useTabView((view) => view.footer);
  // A server-paged window can come up short (the store holds only so many
  // rows); the index's range has to end where the cards do.
  const cardsOnPage = useTabView((view) => view.cards.cards.length);
  // The toolbar slice is published by the renderer; before the first pass it
  // is not there, and the session's own source answers.
  const sourceEndpoint = useTabView(
    (view) => view.toolbar?.sourceEndpoint ?? _state.sourceEndpoint ?? ""
  );
  // Hooks stay unconditional: the notice below returns before the chrome.
  const gridRef = React.useRef<HTMLDivElement | null>(null);
  // The scene dialog's page edges. The pane registers with the same registry
  // the Discover page's lists use (`ui/list-pager`), so the dialog no longer
  // has to know which host it was opened on.
  const turn = tabListTurn();

  // One host adapter for this surface: where the criteria live, which source
  // the pickers read, and how an applied filter is written back.
  const filter = filterFromPage(
    {
      criteria: _state.criteria,
      search: _state.searchQuery,
      perPage: _state.perPage,
      sort: String(_state.sortKey),
    },
    FilmListFilterOptions
  );
  // The two scene-set choices are criteria here too; the cache scope is the
  // reader's only when nothing else forces the store. A stored whole list
  // forces it as well: its switch reads locked on ("stored"), so the sidebar
  // and the dialog do not offer a choice the list cannot take.
  const searching = (_state.searchQuery || "").trim().length > 0;
  const hideCache =
    footer.complete ||
    cacheOnlyForced(_state.sceneState) ||
    searching ||
    tabSortImplied() ||
    filterNeedsCache({ criteria: _state.criteria });
  const kit = useSceneFilter({
    endpoint: sourceEndpoint,
    filter,
    total: footer.total,
    apply: (next) => void applySceneFilter(next),
    withSceneSets: true,
    hideCache,
    // The tab lists one entity's filmography: the pickers offer the studios,
    // performers and tags of those rows, the way native's do. The id has to
    // be the *box* id — `performerId` is the local one this page was opened
    // with, and a catalog row carries the source's id.
    scope: tabScope(sourceEndpoint),
  });

  if (entityState.state === "ignored") {
    return (
      <IgnoredNotice
        onRestore={() => {
          // The tab's read ran while the entity was ignored, and the backend
          // drops an ignored entity's rows. Wait for the field write and read
          // the filmography again; clicking the tab would reuse the old
          // answer (`confirmTabHead` discards a non-refreshed one).
          void Promise.resolve(entityState.set(null)).then(() =>
            loadMissingScenes()
          );
        }}
      />
    );
  }
  if (notice) return <SourceNotice title={notice} hint={hint} />;

  return (
    <SceneListView
      toolbar={<TabToolbar filterButton={kit.button} />}
      tags={kit.tags}
      sidebar={kit.sidebar}
      sidebarOpen={kit.sidebarOpen}
      onToggleSidebar={() => kit.setSidebarOpen(!kit.sidebarOpen)}
      // A catalog read that failed is the shell's error panel, the same one
      // the Discover page shows; the text goes through the shared translation
      // instead of printing the raw message.
      error={errorText ? errText({ message: errorText }) : null}
      onRetry={retryLoad}
      page={footer.page}
      perPage={footer.perPage}
      total={footer.total}
      rowsOnPage={cardsOnPage}
      // The source's count is only a reach until the whole list is stored;
      // without an owned count the read's own count is the honest reach. An
      // empty list is a fact, not an estimate.
      totalIsApproximate={
        footer.total > 0 && (!footer.complete || footer.ownedUnreadable)
      }
      approximateTitle={t("dp.pager.approximate")}
      totalNote={
        footer.ownedUnreadable ? (
          <span
            className="sdl-total-unknown"
            title={t("tab.ownedUnknown")}
            aria-label={t("tab.ownedUnknown")}
          >
            ?
          </span>
        ) : null
      }
      jumpPages={footer.knownPages}
      loading={footer.loading}
      onPage={(page) => void goToPage(page)}
      gridRef={gridRef}
      turn={turn}
      registerPager={registerListPager}
    >
      <SceneGrid gridRef={gridRef} />
      {kit.dialog}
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

/**
 * The tab's picker scope: this entity on the source being read.
 *
 * `boxStashIds` is what the tab's own stream reads with (one id per source);
 * without it there is nothing to scope by, and the section falls back to an
 * unscoped list rather than an empty one.
 */
function tabScope(endpoint: string): Record<string, unknown> | undefined {
  const stashIds = _state.boxStashIds[endpoint];
  if (!stashIds?.length) return undefined;
  return {
    [`${_state.entityType}_ids`]: stashIds,
    missing_only: true,
  };
}
