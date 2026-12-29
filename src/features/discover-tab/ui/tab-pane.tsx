/**
 * The whole tab pane, as one React tree.
 *
 * The pane adapts the tab's session state to the shared entity works surface,
 * which draws the toolbar, filter kit, index, cards and dialog. The notices
 * around it are the tab's own: an ignored entity cannot be listed, and an
 * entity with no usable source has nothing to ask for.
 */
import { DISCOVER_PATH } from "@/constants";
import { pluginSettingsSnapshot } from "@/config/plugin-settings";
import { IgnoredNotice } from "@/features/entity/state/notice";
import { useEntityState } from "@/features/entity/state/hooks";
import {
  EntityWorksSurface,
  type EntityWorksSurfaceHost,
} from "@/features/entity-works";
import { criteriaSeeded } from "@/features/filter/scene-criteria";
import { clampStreamPageSize, usePageSize } from "@/features/core/state";
import { errText } from "@/lib/failure-text";
import { t } from "@/lib/i18n";
import { useLocale } from "@/ui/hooks/use-locale";
import { appUrl } from "@/lib/url";
import { Button } from "@/native/stash";
import { getReactDOMClient, hasReact, React } from "@/ui/react";
import { ListStatus } from "@/ui/scene-list/list-status";
import { ScanMenu } from "@/ui/scene-list/scan-menu";
import { SourceSwitch } from "@/ui/source/source-switch";
import {
  applySceneFilter,
  changePerPage,
  goToPage,
  loadMissingScenes,
  refreshTab,
  retryLoad,
  scanEntity,
  scanLatest,
  setSearchQuery,
  setSort,
  setSource,
} from "../controller";
import { missingTotal, tabPages } from "../data/sources";
import { type SessionState, sessionState, useTabStore } from "../state/session";
import { tabListTurn } from "./list-turn";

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
  const unlinked = sessionState.entityLinks === 0;
  return (
    <div className="sdl-empty-note">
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
          {t("native.actions.edit")}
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

/** The page state the shared surface reads, built from the tab's session. */
function tabWorksHost(
  tab: SessionState,
  perPage: number
): EntityWorksSurfaceHost {
  const total = missingTotal();
  const endpoint = tab.sourceEndpoint || "";
  return {
    read: {
      page: { items: tab.cachedMissing, window: tabPages.currentWindow },
      loading: !!tab.pageLoading || tab.viewState === "loading",
      error: tab.loadError ? errText({ message: tab.loadError }) : null,
      // The reach is only uncertain once there are rows to count.
      approximate: total > 0 && (!tabPages.storedWhole || tab.tabOwnedFailed),
      onPage: goToPage,
      onRetry: () => void retryLoad(),
      turn: tabListTurn(),
    },
    filter: {
      criteria: tab.criteria,
      search: tab.searchQuery,
      seeded: criteriaSeeded(tab.criteria),
      settings: pluginSettingsSnapshot(),
      endpoint,
      scope: tabScope(endpoint),
      filterTotal: total,
      apply: (next) => void applySceneFilter(next),
      setSearch: (query) => void setSearchQuery(query),
      setSort: (key, dir) => void setSort(key, dir),
      setPerPage: (size) => void changePerPage(size),
    },
    list: {
      page: tab.currentPage,
      perPage,
      view: "tab",
      sortBy: tab.sortKey,
      sortDir: tab.sortDir === "ASC" ? "asc" : "desc",
    },
    slots: {
      sourceSwitch: (
        <SourceSwitch
          id="sdl-tab-source"
          options={tab.sourceOptions}
          value={tab.sourceEndpoint}
          onPick={(candidate) => void setSource(candidate)}
        />
      ),
      extra: (
        <ScanMenu
          onLatest={() => void scanLatest()}
          onFull={() => void scanEntity()}
        />
      ),
      status: (
        <ListStatus
          cached={tab.filteredCount}
          confirmedAt={tab.tabFetchedAt}
          refreshing={tab.refreshing}
          failed={!!tab.refreshFailed}
          onRetry={() => void refreshTab()}
        />
      ),
    },
  };
}

export function TabPane(): unknown {
  useLocale();
  const perPage = clampStreamPageSize(usePageSize());
  const tab = useTabStore();
  // An ignored entity has no list to show: the state is what took its scenes
  // out of every Discover list, this tab included. Drawn first, because it
  // answers "why is this empty" before any read can.
  const entityState = useEntityState(
    sessionState.entityType,
    sessionState.performerId
  );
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

  return <EntityWorksSurface host={tabWorksHost(tab, perPage)} />;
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
  const stashIds = sessionState.boxStashIds[endpoint];
  if (!stashIds?.length) return undefined;
  return {
    [`${sessionState.entityType}_ids`]: stashIds,
    missing_only: true,
  };
}
