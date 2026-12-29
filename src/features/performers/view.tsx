/**
 * The Discover performers view: local performers with new releases, the
 * co-stars of the followed performers, or the source's trending and cached
 * performers.
 *
 * All four lists are aggregated, filtered, searched, ordered and paged by the
 * store (`performers.list`); this page asks for one window and draws it. It is
 * the scenes page's shape around performer cards: the mode tabs, a toolbar
 * (search, sort, page size, source, zoom), the index and a pager.
 */
import { t } from "@/lib/i18n";
import { noteImage } from "@/lib/image-cache";
import { appUrl, discoverPerformerPath } from "@/lib/url";
import type { EntityTab } from "@/config/entity-tabs";
import { React } from "@/ui/react";
import {
  defaultPerformerSortDir,
  type PerformerSortKey,
  type PerformerSource,
} from "@/config/performer-list";
import { performerSortOptions } from "./route";
import type { SceneStateFilter } from "@/config/scene-state";
import {
  performerFilterValues,
  releasedOnlyOf,
  savedPerformerShape,
  sceneFilterValues,
  sceneStateOf,
} from "@/config/list-preferences";
import type {
  PerformerFilter,
  PerformerGender,
} from "@/config/performer-filter";
import { pluginSettingsSnapshot } from "@/config/plugin-settings";
import { pageActions } from "@/features/core/context";
import {
  MAX_STREAM_PAGE_SIZE,
  setPageDataset,
  setPageSize,
  usePageSize,
  usePageStore,
} from "@/features/core/state";
import { usePluginSettings } from "@/ui/hooks/use-plugin-settings";
import {
  PerformerGrid,
  type PerformerCardOptions,
} from "@/ui/cards/performer-card";
import { PerformerFilterButtons } from "@/ui/filters/performer-filter-buttons";
import { errText } from "@/lib/failure-text";
import { Tabs } from "@/ui/controls/tabs";
import { ListToolbar, type ListBinding } from "@/ui/scene-list/list-binding";
import { SceneListView } from "@/ui/scene-list/view";
import { SceneSourceSwitch } from "@/features/core/scene-source-switch";
import { seedSceneCriteria } from "@/features/filter/scene-criteria";
import { usePageCriteriaSeeded } from "@/features/core/list-binding";
import type { PerformersListData } from "./data";
import {
  PerformerListFilterOptions,
  removeLibraryFilter,
  setLibraryFilter,
} from "@/features/filter/performers/model";
import { filterFromPage, filterToPage } from "@/features/filter/host";
import { setMultiValues } from "@/features/filter/criteria";
import { setGenderFilter } from "@/features/filter/performers/gender";
import {
  genderShape,
  performerLibraryShape,
  sceneQuickShapes,
  useQuickValue,
} from "@/features/filter/quick";
import {
  setReleasedValues,
  setSceneStateValues,
} from "@/features/filter/criteria";
import { usePerformerFilter } from "@/features/filter/performers/filter";
import type { ListFilterModel } from "@/native/models/list-filter/filter";

function retryDataset(key: string): void {
  setPageDataset(key, { error: undefined });
  pageActions().ensureData([key]);
}

/** The toolbar above the performer grid; the scene-only controls are hidden. */
function PerformerToolbar(props: {
  search: string;
  perPage: number;
  zoom: number;
  releasedOnly: boolean;
  /** The released/gender/library/state criteria hold shapes they cannot draw. */
  releasedFrozen: boolean;
  genderFrozen: boolean;
  libraryFrozen: boolean;
  sceneStateFrozen: boolean;
  sceneState?: SceneStateFilter;
  filter: PerformerFilter;
  libraryLocked: boolean;
  filterButton?: unknown;
  onGender(gender: PerformerGender): void;
  onTrans(trans: boolean): void;
  onLibrary(lib: boolean): void;
  onReleasedOnly(only: boolean): void;
  onSceneState(next: SceneStateFilter): void;
  onZoom(zoom: number): void;
}): unknown {
  const sortBy = usePageStore((state) => state.query.performerSort);
  const sortDirection = usePageStore((state) => state.query.performerSortDir);
  const binding: ListBinding = {
    search: props.search,
    onSearch: (query) => pageActions().setSearch?.(query),
    sortBy,
    sortOptions: performerSortOptions(),
    onSortBy: (key) => {
      const next = key as PerformerSortKey;
      pageActions().setPerformerSort?.(next, defaultPerformerSortDir(next));
    },
    onReshuffleSort: () => pageActions().reshufflePerformerSort?.(),
    sortDirection,
    onSortDirection: (dir) => pageActions().setPerformerSort?.(sortBy, dir),
    perPage: props.perPage,
    onPerPage: (size) => {
      setPageSize(size);
      pageActions().restartDataset?.("performers");
    },
    zoom: props.zoom,
    onZoom: props.onZoom,
    // The lists are derived from the same scenes, so the scene filters are
    // the reader's to change here too.
    releasedOnly: props.releasedOnly,
    releasedFrozen: props.releasedFrozen,
    onReleasedOnly: (only) => props.onReleasedOnly(only),
    sceneState: props.sceneState,
    sceneStateFrozen: props.sceneStateFrozen,
    onSceneState: (next) => props.onSceneState(next),
  };
  return (
    <ListToolbar
      binding={binding}
      slots={{
        filterButton: props.filterButton,
        sourceSwitch: <SceneSourceSwitch />,
        filters: (
          <PerformerFilterButtons
            filter={props.filter}
            libraryLocked={props.libraryLocked}
            genderFrozen={props.genderFrozen}
            libraryFrozen={props.libraryFrozen}
            onGender={props.onGender}
            onTrans={props.onTrans}
            onLibrary={props.onLibrary}
          />
        ),
      }}
      showReleased
    />
  );
}

/** The entity-page tab a mode's cards open (the hot tab lands with its read). */
const MODE_TAB: Record<PerformerSource, EntityTab | null> = {
  local: "recent",
  co: "costars",
  hot: "hot",
  cached: "scenes",
};

/** The card for one performer row, in the mode's own words. */
function cardFor(
  mode: PerformerSource,
  row: PerformersListData["performers"][number],
  endpoint: string
): PerformerCardOptions {
  noteImage(row.image, row.imageLocal);
  const image = row.libraryImage || row.image || undefined;
  const tab = MODE_TAB[mode];
  const href = appUrl(discoverPerformerPath(row.id, endpoint, tab));
  const base: PerformerCardOptions = {
    name: row.name,
    image,
    endpoint,
    stashId: row.id,
    href,
    gender: row.gender,
    birthDate: row.birthDate,
    country: row.country,
    sceneCount: row.sceneCount,
    inLibrary: row.inLibrary,
    state: row.state,
  };
  if (mode === "local") {
    return {
      ...base,
      sub: t("sdl.performers.card.popover.newest", {
        date: row.newest || "—",
      }),
      badge: t("sdl.performers.card.ribbon.new", { n: row.sceneCount }),
      badgeTone: "new",
      // On this card the number is the new works: the page it opens lists
      // exactly them.
      sceneCountUrl: discoverPerformerPath(row.id, endpoint, "recent"),
      sceneCountTitle: t("sdl.performers.card.popover.newWorks", {
        n: row.sceneCount,
      }),
      localId: row.localId,
      onOpen: () => {
        window.location.assign(href);
      },
    };
  }
  if (mode === "co") {
    return {
      ...base,
      // The number on this card is the scenes shared with a followed
      // performer; say so, the way the other lists name their counts.
      sceneCountTitle: t("sdl.performers.card.popover.coScenes", {
        n: row.sceneCount,
      }),
      // The same portrait-and-name rows the scene card's performer popover
      // draws: the partners are followed performers, so their library
      // portraits and plugin pages are known.
      partners: row.coWith.map((entry) => ({
        name: entry.name,
        image: entry.image || undefined,
        href: discoverPerformerPath(entry.id, endpoint, "recent"),
      })),
      badge: t("sdl.performers.card.ribbon.coStar"),
      badgeTone: "co",
      onOpen: () => {
        pageActions().openPerformer(
          {
            endpoint,
            stashId: row.id,
            name: row.name,
            image,
            items: [],
          },
          tab
        );
      },
    };
  }
  if (mode === "hot") {
    return {
      ...base,
      badge: row.rank
        ? t("sdl.performers.card.ribbon.rank", { rank: row.rank })
        : undefined,
      badgeTone: "rank",
      sceneCountTitle: t("sdl.performers.card.popover.trendingScenes", {
        n: row.sceneCount,
      }),
      onOpen: () => {
        pageActions().openPerformer(
          {
            endpoint,
            stashId: row.id,
            name: row.name,
            image,
          },
          tab
        );
      },
    };
  }
  return {
    ...base,
    sceneCountUrl: discoverPerformerPath(row.id, endpoint, tab),
    sceneCountTitle: t("sdl.performers.card.popover.cachedScenes", {
      n: row.sceneCount,
    }),
    onOpen: () => {
      pageActions().openPerformer(
        {
          endpoint,
          stashId: row.id,
          name: row.name,
          image,
        },
        tab
      );
    },
  };
}

export function PerformersView(): unknown {
  const entry = usePageStore((state) => state.datasets.performers);
  const data = entry?.data as PerformersListData | undefined;
  const source = usePageStore((state) => state.query.performerSource);
  const criteria = usePageStore((state) => state.query.criteria);
  const search = usePageStore((state) => state.query.search);
  const requestedPage = usePageStore((state) => state.query.page);

  // The page's own mode row, in the scenes page's shape.
  const tabs = (
    <Tabs
      className="sdl-dp-modes"
      active={source}
      onSelect={(id) => pageActions().setPerformerMode?.(id as PerformerSource)}
      // The mode is a query parameter on the performers view, so a new tab
      // opens that list.
      hrefFor={(id: string) =>
        pageActions().viewHref?.("performers", `mode=${id}`) ?? ""
      }
      entries={[
        { id: "local", label: t("sdl.performers.mode.local") },
        { id: "co", label: t("sdl.performers.mode.co") },
        { id: "hot", label: t("sdl.performers.mode.hot") },
        { id: "cached", label: t("sdl.performers.mode.cached") },
      ]}
    />
  );

  const [zoom, setZoom] = React.useState(1);
  // The saved preferences seed this mount's criteria once; clearing a filter
  // afterwards must not bring the default back on the next render. A view
  // switch remounts the page, which is a new visit and seeds again.
  const defaultsSeeded = React.useRef(false);
  const perPage = Math.min(usePageSize(), MAX_STREAM_PAGE_SIZE);
  const settings = usePluginSettings();
  // The saved answers a list that names no criteria opens with; the criteria
  // are the list's truth (see `scene-criteria`).
  const sceneDefaults = sceneFilterValues(settings);
  // The toolbar's quick buttons read and write the same criteria as the dialog
  // and the sidebar, so there is one filter with three ways into it.
  const filterModel = filterFromPage(
    { criteria, search },
    PerformerListFilterOptions
  );
  // A quick control shows one value; `quick` keeps its last representable one
  // while the dialog has the criterion in a shape it cannot draw.
  const savedFilter = savedPerformerShape(settings);
  const gender = useQuickValue(genderShape(filterModel), {
    gender: savedFilter.gender,
    trans: savedFilter.trans,
  });
  const library = useQuickValue(
    performerLibraryShape(filterModel),
    savedFilter.lib
  );
  const filter: PerformerFilter = {
    gender: gender.value.gender,
    trans: gender.value.trans,
    lib: library.value,
  };
  const seeded = usePageCriteriaSeeded();
  const stateDefault = sceneStateOf(sceneDefaults.scene_state) ?? "normal";
  const shapes = sceneQuickShapes(filterModel, stateDefault, seeded);
  const released = useQuickValue(
    shapes.released,
    releasedOnlyOf(sceneDefaults.released)
  );
  const stateQuick = useQuickValue(shapes.sceneState, stateDefault);
  const releasedOnly = released.value;
  // Null: the list applies no state filter, and the toolbar then offers no
  // state button rather than claiming the saved setting.
  const quickSceneState = stateQuick.value;
  const applyFilter = (next: ListFilterModel): void => {
    const page = filterToPage(next);
    pageActions().setPerformerFilter?.({
      criteria: page.criteria,
      search: page.search,
    });
  };
  // The saved preferences are the page's opening filter now that the quick
  // buttons edit the criteria: seed them once, and leave an address's own
  // criteria alone. Clearing a filter later must not bring the default back.
  React.useEffect(() => {
    if (defaultsSeeded.current) return;
    const snapshot = pluginSettingsSnapshot();
    if (!snapshot) return;
    // An address that names criteria is a visit with a filter already chosen
    // (a back step, an edited link). The page's own address sync runs after
    // this effect, so without this check the defaults would be seeded into an
    // empty page criteria, rewrite the address and reset the page to 1
    // before the address's own values land.
    if (seeded) {
      defaultsSeeded.current = true;
      return;
    }
    defaultsSeeded.current = true;
    const defaults = performerFilterValues(snapshot);
    const has = (type: string): boolean =>
      filterModel.criteria.some(
        (criterion) => criterion.criterionOption.type === type
      );
    let next = filterModel;
    // The saved values are the criteria; empty is the neutral answer and needs
    // no criterion at all.
    if (!has("gender") && defaults.gender.length) {
      next = setMultiValues(next, "gender", defaults.gender);
    }
    // A local list's rows are all library records, so the library switch has
    // nothing to answer there; seeding "missing" would empty it.
    if (!has("library") && defaults.library.length && source !== "local") {
      next = setMultiValues(next, "library", defaults.library);
    }
    // The window and the state come from the same seed every list uses (the
    // performers list carries no cache criterion of its own).
    next = seedSceneCriteria(next, sceneDefaults, { library: false });
    if (next !== filterModel) applyFilter(next);
    // The model is the render's own; the seed runs once when settings land.
  }, [settings]);
  // An older address (or a saved preference from another tab) may carry a
  // library criterion into the local list. Clear it; the rows are all library
  // records, so "missing" can only answer with an empty list.
  React.useEffect(() => {
    if (source !== "local") return;
    const hasLibrary = filterModel.criteria.some(
      (criterion) => criterion.criterionOption.type === "library"
    );
    if (!hasLibrary) return;
    applyFilter(removeLibraryFilter(filterModel));
  }, [source, criteria]);
  const filterKit = usePerformerFilter({
    filter: filterModel,
    total: data?.total ?? 0,
    libraryLocked: source === "local",
    onApply: applyFilter,
  });
  const toolbar = (
    <PerformerToolbar
      search={search}
      perPage={perPage}
      zoom={zoom}
      releasedOnly={releasedOnly}
      releasedFrozen={released.frozen}
      genderFrozen={gender.frozen}
      libraryFrozen={library.frozen}
      sceneStateFrozen={stateQuick.frozen}
      sceneState={quickSceneState ?? undefined}
      filter={filter}
      libraryLocked={source === "local"}
      filterButton={filterKit.button}
      onGender={(gender) =>
        applyFilter(setGenderFilter(filterModel, gender, filter.trans))
      }
      onTrans={(trans) =>
        applyFilter(setGenderFilter(filterModel, filter.gender, trans))
      }
      onLibrary={(lib) => applyFilter(setLibraryFilter(filterModel, lib))}
      onReleasedOnly={(only) =>
        applyFilter(setReleasedValues(filterModel, only ? ["released"] : []))
      }
      onSceneState={(next) =>
        applyFilter(setSceneStateValues(filterModel, [next]))
      }
      onZoom={setZoom}
    />
  );

  // A filter change clears the dataset and starts a read. The shell below
  // stays mounted through it — the sidebar used to vanish for that frame,
  // which re-laid the page out and read as a flash.
  // Rebuilding the cards is only worth it when the rows or the list change;
  // the zoom control repaints the grid on every step.
  const cards: PerformerCardOptions[] = React.useMemo(
    () =>
      data
        ? data.performers.map((row) =>
            cardFor(source, row, data.source.endpoint)
          )
        : [],
    [data, source]
  );

  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const page = Math.min(Math.max(1, requestedPage), totalPages);
  const serverError = entry?.error;

  const changePage = (next: number): void => {
    void pageActions().turnDataset?.("performers", next);
  };

  return (
    <>
      {tabs}
      <SceneListView
        toolbar={toolbar}
        tags={filterKit.tags}
        sidebar={filterKit.sidebar}
        sidebarOpen={filterKit.sidebarOpen}
        onToggleSidebar={() => filterKit.setSidebarOpen(!filterKit.sidebarOpen)}
        page={page}
        perPage={perPage}
        total={total}
        rowsOnPage={cards.length}
        loading={!data || entry?.loading === true}
        error={serverError ? errText(serverError) : null}
        onRetry={() => retryDataset("performers")}
        onPage={changePage}
      >
        <PerformerGrid cards={cards} zoom={zoom} />
      </SceneListView>
      {filterKit.dialog}
    </>
  );
}
