/**
 * One address, read once.
 *
 * A pure record: the path and the query in, what they name out. Nothing reads
 * the page store or the window, so the page's start, the router's effect and
 * the polling fallback all apply the same answer instead of parsing it each.
 */
import {
  DEFAULT_PERFORMER_SOURCE,
  defaultPerformerSortDir,
  type PerformerSortDir,
  type PerformerSortKey,
  type PerformerSource,
} from "@/config/performer-list";
import {
  performerSeedFromSearch,
  performerSortFromSearch,
  performerSourceFromSearch,
} from "@/features/performers/route";
import {
  DEFAULT_SEARCH_BY,
  searchByFromSearch,
  searchFromSearch,
  type SearchBy,
} from "@/config/search";
import {
  defaultSortFor,
  sortAllowed,
  sortFromSearch,
  type SortDir,
  type SortKey,
} from "@/config/sort";
import { criteriaFromSearch } from "@/features/filter/host";
import { pageFromSearch } from "@/lib/url";
import {
  endpointFromSearch,
  entityPathWithoutId,
  MODE_VIEWS,
  enabledMode,
  PAGE_VIEWS,
  performerIdFromPath,
  performerTabFromPath,
  studioIdFromPath,
  studioTabFromPath,
  tagIdFromPath,
  tagTabFromPath,
  viewFromPath,
} from "./views";

/** One entity page's path: its id, its tab and the source it names. */
export interface EntityAddress {
  id: string | null;
  tab: string | null;
  endpoint: string | null;
}

/** The performers view's own page layers. */
export interface PerformerListAddress {
  source: PerformerSource;
  sort: PerformerSortKey;
  dir: PerformerSortDir;
  seed: number | null;
}

/** Everything an address names, in one record. */
export interface Address {
  view: string;
  /** The scenes tab's mode, when the path is `/scenes`; null otherwise. */
  mode: string | null;
  /** The path named an entity page without an id, so it opens nothing. */
  emptyEntity: boolean;
  page: number;
  /** The `endpoint` query parameter: the list's source or the entity's. */
  source: string | null;
  sort: { key: SortKey; dir: SortDir; seed: number };
  query: string;
  searchBy: SearchBy;
  criteria: string[];
  performer: EntityAddress;
  studio: EntityAddress;
  tag: EntityAddress;
  /** The performers view's own layers; null on every other view. */
  performers: PerformerListAddress | null;
}

function performerListAddress(search: string): PerformerListAddress {
  const picked = performerSortFromSearch(search);
  const key = picked?.key ?? "";
  return {
    source: performerSourceFromSearch(search) ?? DEFAULT_PERFORMER_SOURCE,
    sort: key,
    dir: picked?.dir ?? defaultPerformerSortDir(key),
    // The seed only outlives the page turn for the shuffle; every other sort
    // carries none. Reading it here is what a reload or a shared link needs.
    seed: key === "random" ? performerSeedFromSearch(search) : null,
  };
}

export function parseAddress(pathname: string, search: string): Address {
  const view = viewFromPath(pathname, search);
  const endpoint = endpointFromSearch(search);
  const picked = sortFromSearch(search);
  const tab = performerTabFromPath(pathname);
  const chosen =
    picked && sortAllowed(view, picked.key, tab)
      ? picked
      : view === "performerFilter" && tab === "hot"
        ? defaultSortFor("trending")
        : defaultSortFor(view);
  return {
    view,
    mode: (MODE_VIEWS as readonly string[]).includes(view)
      ? enabledMode(view)
      : null,
    emptyEntity: entityPathWithoutId(pathname),
    page: PAGE_VIEWS.has(view) ? (pageFromSearch(search) ?? 1) : 1,
    source: endpoint,
    sort: {
      key: chosen.key,
      dir: chosen.dir,
      seed: chosen.seed ?? 0,
    },
    query: searchFromSearch(search) ?? "",
    searchBy:
      view === "search" ? searchByFromSearch(search) : DEFAULT_SEARCH_BY,
    criteria: criteriaFromSearch(search),
    performer: {
      id: performerIdFromPath(pathname),
      tab: performerTabFromPath(pathname),
      endpoint,
    },
    studio: {
      id: studioIdFromPath(pathname),
      tab: studioTabFromPath(pathname),
      endpoint,
    },
    tag: {
      id: tagIdFromPath(pathname),
      tab: tagTabFromPath(pathname),
      endpoint,
    },
    performers: view === "performers" ? performerListAddress(search) : null,
  };
}
