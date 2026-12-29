/**
 * Writes an address: the view's own path, then the page layers it carries.
 *
 * `buildAddress` takes the state it reads, so a test can build one address
 * without the page; `pathForView` and `viewHref` are the page's thin calls.
 */
import {
  withPerformerModeParam,
  withPerformerSeedParam,
  withPerformerSortParams,
} from "@/features/performers/route";
import type {
  PerformerSortDir,
  PerformerSortKey,
  PerformerSource,
} from "@/config/performer-list";
import {
  type SearchBy,
  withSearchByParam,
  withSearchParam,
} from "@/config/search";
import {
  defaultSortFor,
  sortAllowed,
  withSortParams,
  type SortDir,
  type SortKey,
} from "@/config/sort";
import { DISCOVER_PATH } from "@/constants";
import { withCriteriaParams } from "@/features/filter/host";
import { appUrl, withPageParam, withSourceParam } from "@/lib/url";
import { usePageStore } from "@/features/core/state";
import {
  ENTITY_KINDS,
  ENTITY_ROUTES,
  MODE_VIEWS,
  modeParam,
  PAGE_VIEWS,
  routableView,
  SOURCE_VIEWS,
  SORT_VIEWS,
} from "./views";

/** The page store fields an address is built from. */
export interface AddressState {
  view: string;
  scenesMode: string;
  page: number;
  criteria: string[];
  search: string;
  searchBy: SearchBy;
  sortKey: SortKey;
  sortDir: SortDir;
  sortSeed: number;
  sourceEndpoint: string | null;
  performerSource: PerformerSource;
  performerSort: PerformerSortKey;
  performerSortDir: PerformerSortDir;
  performerSeed: number | null;
  performerGroup: unknown;
  performerId: string | null;
  performerTab: string | null;
  performerEndpoint: string | null;
  studioId: string | null;
  studioTab: string | null;
  studioEndpoint: string | null;
  tagId: string | null;
  tagTab: string | null;
  tagEndpoint: string | null;
}

/** The id the address names for one entity page, group-first for performers. */
function entityId(state: AddressState, kind: (typeof ENTITY_KINDS)[number]) {
  if (kind === "performer") {
    // A card from another source carries the box id in the group; the page's
    // own id is the address's, which the group overrides while it is painted.
    const group = state.performerGroup as
      | { performer?: { stashId?: string } }
      | null
      | undefined;
    return group?.performer?.stashId || state.performerId;
  }
  if (kind === "studio") return state.studioId;
  return state.tagId;
}

/** One entity page's path, or null when the state knows no id for it. */
function entityPath(
  state: AddressState,
  kind: (typeof ENTITY_KINDS)[number]
): string | null {
  const route = ENTITY_ROUTES[kind];
  const id = entityId(state, kind);
  if (!id) return null;
  // The tab is a path segment, as it is on Stash's own detail pages.
  const tab = state[route.tab];
  const segment = tab ? `/${encodeURIComponent(tab)}` : "";
  const endpoint = state[route.endpoint];
  const query = endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : "";
  return `${DISCOVER_PATH}/${route.segment}/${encodeURIComponent(id)}${segment}${query}`;
}

/** The view's own address, before the page-layer parameters are added. */
export function viewPath(state: AddressState, view: string): string {
  for (const kind of ENTITY_KINDS) {
    if (ENTITY_ROUTES[kind].view === view) {
      // An entity page without an id is an address that names nothing; the
      // page sends those to its root (see `entityPathWithoutId`).
      return entityPath(state, kind) ?? DISCOVER_PATH;
    }
  }
  if (view === "scenes") {
    return `${DISCOVER_PATH}/scenes?mode=${modeParam(state.scenesMode)}`;
  }
  if ((MODE_VIEWS as readonly string[]).includes(view)) {
    return `${DISCOVER_PATH}/scenes?mode=${modeParam(view)}`;
  }
  if (!routableView(view) || view === "overview") return DISCOVER_PATH;
  return `${DISCOVER_PATH}/${view}`;
}

/** The address a view is shown at, the page and the filters included. */
export function buildAddress(state: AddressState, view: string): string {
  // The performers view has its own mode/search/sort/page set; the scene
  // filters below do not apply to it.
  if (view === "performers") {
    if (view !== state.view) return viewPath(state, view);
    let performers = viewPath(state, view);
    performers = withPerformerModeParam(performers, state.performerSource);
    performers = withSearchParam(performers, state.search);
    performers = withPerformerSortParams(
      performers,
      state.performerSort,
      state.performerSortDir
    );
    performers = withPerformerSeedParam(performers, state.performerSeed);
    // The release window, the scene state and the library are criteria now,
    // so the address carries them as `c=` like every other filter.
    performers = withCriteriaParams(performers, state.criteria);
    performers = withPageParam(performers, state.page);
    return withSourceParam(performers, state.sourceEndpoint);
  }
  // The sort and the search name the list on screen; an address built for
  // another view (a tab helper, a stale caller) must not borrow them, and a
  // sort key that view does not offer is not written.
  let base = viewPath(state, view);
  if (SORT_VIEWS.has(view) && view === state.view) {
    base = withCriteriaParams(
      withSearchParam(base, state.search),
      state.criteria
    );
    if (view === "search") base = withSearchByParam(base, state.searchBy);
    if (sortAllowed(view, state.sortKey, state.performerTab)) {
      base = withSortParams(
        base,
        { key: state.sortKey, dir: state.sortDir, seed: state.sortSeed },
        defaultSortFor(view)
      );
    }
  }
  // The page-layer source belongs to the windowed views, which choose it on
  // the page; an entity page names the source its card came from through
  // `endpoint` in `viewPath`, so the two never mix. The page is every list's.
  let target = base;
  if (SOURCE_VIEWS.has(view)) {
    target = withSourceParam(target, state.sourceEndpoint);
  }
  if (PAGE_VIEWS.has(view)) target = withPageParam(target, state.page);
  return target;
}

/** The page store's slices as the flat shape an address reads. */
function addressState(): AddressState {
  const { navigation, query } = usePageStore.getState();
  return { ...navigation, ...query } satisfies AddressState;
}

/** The current page's address for one view. */
export function pathForView(view: string): string {
  return buildAddress(addressState(), view);
}

/**
 * A view's clean address, for a link that has to be openable elsewhere.
 *
 * The page drops its filters when the view changes, so a link carries the
 * view alone; `appUrl` adds wherever Stash is mounted.
 */
export function viewHref(view: string, search = ""): string {
  const path = viewPath(addressState(), view);
  const query = String(search || "").replace(/^\?/, "");
  return appUrl(query ? `${path}?${query}` : path);
}
