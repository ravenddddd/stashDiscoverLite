/**
 * The whole tab pane, as one React tree.
 *
 * The pane renders the store directly: the controller and the data layer write
 * the tab's state, and this tree derives the toolbar, the index, the cards and
 * the notice from it on every change. There is no intermediate "published
 * view" to keep in step.
 *
 * There are no fallback panels: the tab is a view over the synced catalog, so
 * an entity with nothing in it looks like native Stash with an empty result
 * set. The one page that is not a result set — an entity with no usable source
 * — is explained in a centered note instead, because an empty grid would not
 * say why.
 */
import { DISCOVER_PATH } from "@/constants";
import { currentRibbonKinds } from "@/config/card-ribbon";
import { sceneKey } from "@/data/scenes";
import { IgnoredNotice } from "@/features/entity/state/notice";
import { useEntityState } from "@/features/entity/state/hooks";
import { useSceneFilter } from "@/features/filter";
import { filterFromPage } from "@/features/filter/host";
import { errText } from "@/lib/errors";
import { t } from "@/lib/i18n";
import { appUrl } from "@/lib/url";
import { Button } from "@/native/stash";
import { FilmListFilterOptions } from "@/native/filter/scene-options";
import { kindOf } from "@/stores/decisions";
import { buildSceneCardView } from "@/ui/scene-card-view";
import { getReactDOMClient, hasReact, React } from "@/ui/react";
import { SceneListView, useSceneList } from "@/ui/scene-list";
import {
  applySceneFilter,
  goToPage,
  loadMissingScenes,
  retryLoad,
} from "../controller";
import {
  getFilteredMissing,
  isItemIgnored,
  knownPageCount,
  missingTotal,
  sceneStateSet,
  tabPages,
} from "../data/sources";
import {
  type SessionState,
  sessionState as _state,
  useTabStore,
} from "../state/session";
import { tabListTurn } from "./list-turn";
import { SceneGrid, type TabCard } from "./scene-card";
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
          {t("sdl.discoverTab.source.edit")}
        </Button>
      ) : (
        // The pane is its own React root, outside Stash's router: a plain
        // anchor is the one navigation it can offer.
        <a
          className="btn btn-primary"
          href={appUrl(`${DISCOVER_PATH}/settings`)}
        >
          {t("sdl.discoverTab.source.openSettings")}
        </a>
      )}
    </div>
  );
}

export function TabPane(): unknown {
  const tab = useTabStore();
  // An ignored entity has no list to show: the state is what took its scenes
  // out of every Discover list, this tab included. Drawn first, because it
  // answers "why is this empty" before any read can.
  const entityState = useEntityState(_state.entityType, _state.performerId);
  // The rows the current filter leaves; the grid and the dialog walk these.
  const states = sceneStateSet();
  const rows = getFilteredMissing(states);
  const total = missingTotal();
  const knownPages = knownPageCount();
  const ribbon = currentRibbonKinds();
  const cards: TabCard[] = rows.map((entry) => ({
    key: sceneKey(entry),
    item: entry,
    view: buildSceneCardView(entry, {
      zoom: tab.zoom,
      // The mark follows the criterion's set, not the toolbar's one word: a
      // two-state selection still marks its ignored rows.
      showIgnored: states?.has("ignored") === true,
      ignored: isItemIgnored(entry),
      owned: entry.state === "owned",
      decision: kindOf(
        String(entry.endpoint ?? ""),
        String(entry.scene?.id ?? "")
      ),
      ribbon,
    }),
  }));
  const loading = !!tab.pageLoading || tab.viewState === "loading";
  // The scene dialog's page edges. The pane registers with the same registry
  // the Discover page's lists use (`ui/list-pager`), so the dialog no longer
  // has to know which host it was opened on. The turn reads through the
  // controller, so the shared list window takes it whole.
  const turn = tabListTurn();
  const list = useSceneList({
    page: tab.currentPage,
    pages: knownPages,
    perPage: tab.perPage,
    total,
    rowsOnPage: rows.length,
    jumpPages: knownPages,
    loading,
    error: tab.loadError ? errText({ message: tab.loadError }) : null,
    turnTo: (next) => goToPage(next),
    turn,
  });

  // One host adapter for this surface: where the criteria live, which source
  // the pickers read, and how an applied filter is written back.
  const filter = filterFromPage(
    {
      criteria: tab.criteria,
      search: tab.searchQuery,
    },
    FilmListFilterOptions
  );
  const kit = useSceneFilter({
    endpoint: tab.sourceEndpoint || "",
    filter,
    total,
    apply: (next) => void applySceneFilter(next),
    // The tab lists one entity's filmography: the pickers offer the studios,
    // performers and tags of those rows, the way native's do. The id has to
    // be the *box* id — `performerId` is the local one this page was opened
    // with, and a catalog row carries the source's id.
    scope: tabScope(tab.sourceEndpoint || ""),
  });

  const notice = sourceNoticeText(tab);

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
  if (notice.title)
    return <SourceNotice title={notice.title} hint={notice.hint} />;

  return (
    <>
      <SceneListView
        {...list.viewProps}
        items={rows}
        toolbar={<TabToolbar filterButton={kit.button} />}
        tags={kit.tags}
        sidebar={kit.sidebar}
        sidebarOpen={kit.sidebarOpen}
        onToggleSidebar={() => kit.setSidebarOpen(!kit.sidebarOpen)}
        onRetry={retryLoad}
        // The source's count is only a reach until the whole list is stored;
        // without an owned count the read's own count is the honest reach. An
        // empty list is a fact, not an estimate.
        totalIsApproximate={
          total > 0 && (!tabPages.storedWhole || tab.tabOwnedFailed)
        }
        approximateTitle={t("dp.pager.approximate")}
        totalNote={
          tab.tabOwnedFailed ? (
            <span
              className="sdl-total-unknown"
              title={t("sdl.discoverTab.ownedUnknown")}
              aria-label={t("sdl.discoverTab.ownedUnknown")}
            >
              ?
            </span>
          ) : null
        }
      >
        <SceneGrid cards={cards} zoom={tab.zoom} />
      </SceneListView>
      {/* Outside the list: the shell drops its children while a read runs or
          the list is empty, and a dialog waiting on that render would open
          late — or never. */}
      {kit.dialog}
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

/**
 * Why there is nothing to ask for.
 *
 * A read that finds no usable source ends in `viewState: ""`, before any page
 * is requested; a catalogue with zero rows is `"empty"` instead and says
 * nothing. The two blank cases are worded apart: no link at all is a fact
 * about the entity, links that no enabled source matches is a fact about the
 * settings.
 */
function sourceNoticeText(state: SessionState): {
  title: string;
  hint: string;
} {
  const none = { title: "", hint: "" };
  if (!state.loadInitiated || state.loadError) return none;
  if (state.viewState !== "" || state.queryBoxes.length > 0) return none;
  return state.entityLinks > 0
    ? {
        title: t("sdl.discoverTab.source.notEnabled"),
        hint: t("sdl.discoverTab.source.notEnabledHint"),
      }
    : {
        title: t("sdl.discoverTab.source.noLink"),
        hint: t("sdl.discoverTab.source.noLinkHint"),
      };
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
