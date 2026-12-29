/**
 * One entity's works, drawn once from a host's read and list state.
 *
 * The standalone entity pages and the injected Discover tab supply their own
 * state and actions through `EntityWorksSurfaceHost`; this component owns the
 * list chrome: the filter dialog and sidebar, the toolbar binding, the pager,
 * the decision projection and the card grid.
 */
import type { EntityWorkItem } from "@/data/entity-works";
import { pagerFromWindow } from "@/data/window-pager";
import { useSceneStateFilteredItems } from "@/features/filter/decision-visibility";
import { useSceneQuickFiltersFor } from "@/features/filter/quick";
import { sceneListBinding } from "@/features/filter/scene-binding";
import { useSceneFilter } from "@/features/filter";
import {
  DiscoverSceneCard,
  sceneCardKey,
  type SceneItem,
} from "@/features/scene-card";
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import { ListToolbar } from "@/ui/scene-list/list-binding";
import { useSceneList } from "@/ui/scene-list/use-scene-list";
import { SceneGrid, SceneListView } from "@/ui/scene-list/view";
import type { EntityWorksSurfaceHost } from "./host";

export function EntityWorksSurface(props: {
  host: EntityWorksSurfaceHost;
}): unknown {
  const host = props.host;
  const quick = useSceneQuickFiltersFor({
    criteria: host.filter.criteria,
    search: host.filter.search,
    settings: host.filter.settings,
    seeded: host.filter.seeded,
  });
  const pager = pagerFromWindow(host.read.page?.window, host.list.perPage);
  const total = pager.total;
  const totalPages = pager.pages;
  const current = Math.min(host.list.page, totalPages);
  const items = useSceneStateFilteredItems<EntityWorkItem>(
    host.read.page?.items,
    quick.model,
    host.repaintRevision
  );
  const busy =
    host.read.loading === true || (host.read.page === null && !host.read.error);
  const filterKit = useSceneFilter({
    endpoint: host.filter.endpoint,
    filter: quick.model,
    total: host.filter.filterTotal,
    apply: host.filter.apply,
    scope: host.filter.scope,
  });
  const list = useSceneList({
    page: current,
    pages: totalPages,
    perPage: host.list.perPage,
    total,
    rowsOnPage: items.length,
    jumpPages: pager.jumpPages,
    loading: busy,
    error: host.read.error ?? null,
    turnTo: host.read.onPage,
    turn: host.read.turn,
    repaint: host.read.repaint,
  });
  const binding = sceneListBinding({
    view: host.list.view,
    perPage: host.list.perPage,
    onPerPage: host.filter.setPerPage,
    zoom: list.zoom,
    onZoom: list.setZoom,
    quick,
    state: {
      search: host.filter.search,
      sortBy: host.list.sortBy,
      sortDir: host.list.sortDir,
    },
    actions: {
      setSearch: host.filter.setSearch,
      setSort: host.filter.setSort,
      setFilter: host.filter.apply,
    },
  });

  React.useEffect(() => {
    if (host.read.page && host.list.page > totalPages) {
      host.read.onPageOutOfRange?.(totalPages);
    }
  }, [host.read.page, host.list.page, totalPages, host.read.onPageOutOfRange]);

  return (
    <>
      <SceneListView
        {...list.viewProps}
        totalIsApproximate={host.read.approximate === true}
        approximateTitle={t("sdl.scenes.list.pager.approximate")}
        items={items}
        tags={filterKit.tags}
        sidebar={filterKit.sidebar}
        sidebarOpen={filterKit.sidebarOpen}
        onToggleSidebar={() => filterKit.setSidebarOpen(!filterKit.sidebarOpen)}
        onRetry={host.read.onRetry}
        toolbar={
          <ListToolbar
            binding={binding}
            slots={{
              filterButton: filterKit.button,
              sourceSwitch: host.slots?.sourceSwitch,
              extra: host.slots?.extra,
              status: host.slots?.status,
            }}
          />
        }
      >
        <SceneGrid zoom={list.zoom}>
          {items.map((item, index) => (
            <DiscoverSceneCard
              key={sceneCardKey(item as unknown as SceneItem, index)}
              item={item as unknown as SceneItem}
              zoom={list.zoom}
              onOpen={host.onCardOpen}
            />
          ))}
        </SceneGrid>
      </SceneListView>
      {filterKit.dialog}
    </>
  );
}
