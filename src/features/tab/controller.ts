/**
 * The tab's controller: load, paging, and the small view actions.
 *
 * The tab is one source's view of one entity. Opening it reads two counts
 * (what the source lists, what the library already owns) and one page; deeper
 * pages are fetched on demand and stored, so paging back is local.
 */
import { type StashBox, getStashBoxes } from "@/data/source-rows";
import {
  effectiveIncludeUpcoming,
  effectiveSceneState,
  effectiveShowOwned,
} from "@/config/list-preferences";
import type { SceneStateFilter } from "@/config/scene-state";
import { FilmListFilterOptions } from "@/native/filter/scene-options";
import {
  setIncludeOwned as setLibraryIncludeOwned,
  setReleasedValues,
  setSceneStateValues,
} from "@/features/filter/criteria";
import {
  criteriaSeeded,
  readSceneCriteria,
  seedSceneCriteria,
} from "@/features/filter/scene-criteria";
import {
  ownedShape,
  releasedShape,
  sceneStateShape,
} from "@/features/filter/quick";
import {
  DATE_DESC,
  randomSeed,
  sortFromSearch,
  withSortParams,
  type SortDir,
  type SortKey,
} from "@/config/sort";
import { searchFromSearch, withSearchParam } from "@/config/search";
import type { ListFilterModel } from "@/native/filter/filter";
import {
  criteriaCleared,
  criteriaFromSearch,
  filterToPage,
  filterFromPage,
  withCriteriaParams,
} from "@/features/filter/host";
import {
  type PluginSettings,
  readPluginSettings,
} from "@/config/plugin-settings";
import { entitySources, pickEntitySource } from "@/config/source-order";
import { sessionSource } from "@/stores/session-source";
import { t } from "@/lib/i18n";
import { boxNameForEndpoint } from "@/lib/box-name";
import { runPluginTask, scanScope, catalogLatest } from "@/api/catalog";
import { pluginErrorMessage } from "@/api/plugin-op";
import { toast } from "@/ui/toast";
import {
  MAX_PAGE_SIZE,
  sessionState as _state,
} from "@/features/tab/state/session";
import {
  discoverPageUrl,
  discoverPathBase,
  replaceUrlSilently,
  withEndpointParam,
} from "@/features/tab/route";
import {
  type LocalEntity,
  LOCAL_LOADERS,
  loadLocalPerformer,
} from "./data/local";
import { requestTabRepaint } from "./data/runtime";
import { entityStream } from "@/data/entity-works";
import {
  confirmTabHead,
  knownPageCount,
  loadTabPage,
  missingPageCount,
} from "./data/sources";

/**
 * Which read is the current one.
 *
 * A load is several round trips; an entity change (or a second load, a retry
 * or a source switch) must make the older one's answer unusable. `resetPerformerState`
 * bumps this too, so leaving and returning to the same entity cannot revive a
 * read that was already in flight.
 */
let loadSeq = 0;

export function invalidateTabLoads(): void {
  loadSeq += 1;
  _state.loadGeneration += 1;
}

/** Reads what the catalog has for the current entity, one page at a time. */
export async function loadMissingScenes(): Promise<void> {
  const performerId = _state.performerId;
  if (!performerId) return;
  const startType = _state.entityType;
  const seq = ++loadSeq;
  _state.loadGeneration += 1;
  // The load may not write into a different entity's state: every write below
  // sits behind one of these checks.
  const stale = (): boolean =>
    seq !== loadSeq ||
    _state.performerId !== performerId ||
    _state.entityType !== startType;

  _state.loadInitiated = true;
  _state.loadError = "";
  _state.currentPage = 1;
  _state.cachedMissing = [];
  _state.searchQuery = "";
  _state.filteredCount = 0;
  // The window belongs to the read that answered it; a new read starts from
  // the reach it returns.
  _state.tabWindow = null;
  _state.tabWindowKey = "";
  _state.tabOwnedFailed = false;
  _state.tabStoredWhole = false;
  _state.entityLinks = 0;
  _state.pageLoading = false;
  _state.refreshing = false;
  _state.refreshFailed = false;
  // The pane shows Stash's loading panel until this read answers (or fails).
  _state.viewState = "loading";

  requestTabRepaint();

  try {
    const [performer, boxes, settings] = await Promise.all([
      (LOCAL_LOADERS[_state.entityType] ?? loadLocalPerformer)(performerId),
      getStashBoxes(),
      readPluginSettings(),
    ]);
    if (stale()) return;

    // The list's criteria are its whole page layer: the dialog's, the release
    // window, the scene state and the cache scope. A deep link arrives through
    // the injected tab's captured intent (Stash's redirect drops the query);
    // an address that names none is seeded from the session pick and the
    // setting, the way the Discover scenes lists open.
    const search = String(window.location.search || "");
    _state.criteria = criteriaFromSearch(search);
    // The session pick and the setting seed only the entries the address does
    // not name; a shared link keeps its own (see `scene-criteria`). The bare
    // `c=` marker is the reader clearing the list: nothing is seeded then,
    // and the marker stays in the address so a reload stays cleared too.
    const cleared = criteriaCleared(_state.criteria);
    const defaults = {
      includeUpcoming: effectiveIncludeUpcoming(null, settings),
      sceneState: effectiveSceneState(null, settings),
      showOwned: effectiveShowOwned(settings),
    };
    let film = filterFromPage(
      { criteria: _state.criteria },
      FilmListFilterOptions
    );
    if (!cleared) {
      film = seedSceneCriteria(film, defaults);
      _state.criteria = film.criteriaQueryParams();
    }
    const read = readSceneCriteria(film, defaults, true);
    // A first paint with a criterion the quick control cannot draw shows the
    // settings' default; a representable one is the list's own truth.
    const released = releasedShape(film);
    const owned = ownedShape(film);
    const state = sceneStateShape(film, defaults.sceneState, true);
    _state.releasedOnly = released.representable
      ? released.value
      : !defaults.includeUpcoming;
    _state.releasedFrozen = !released.representable;
    _state.includeOwned = owned.representable
      ? owned.value
      : defaults.showOwned;
    _state.ownedFrozen = !owned.representable;
    _state.sceneState = state.representable ? state.value : defaults.sceneState;
    _state.sceneStateFrozen = !state.representable;
    _state.cacheOnly = read.cacheOnly;
    // The address carries the criteria once they are seeded; a reload or a
    // shared link then opens the same list.
    if (_state.tabActive) syncPageUrl();
    // The sort is this page's own: the address names it, or the list opens at
    // date-descending. `hot` belongs to the Discover ranking, not the tab.
    const sortFromAddress = sortFromSearch(search);
    const tabSort =
      sortFromAddress && sortFromAddress.key !== "hot"
        ? sortFromAddress
        : DATE_DESC;
    _state.sortKey = tabSort.key;
    _state.sortDir = tabSort.dir === "asc" ? "ASC" : "DESC";
    _state.sortSeed = tabSort.seed ?? 0;
    // The search is this page's own as well: the address names it, or the tab
    // opens with an empty query.
    _state.searchQuery = searchFromSearch(search) ?? "";

    if (!performer) {
      throw new Error(
        _state.entityType === "studio"
          ? t("tab.error.studioNotFound")
          : _state.entityType === "tag"
            ? t("tab.error.tagNotFound")
            : t("tab.error.performerNotFound")
      );
    }

    const stashIdMap = applyEntity(performer);
    // The entity's own links, before the settings have a say: zero is "this
    // page cannot be asked", while links that no enabled source matches is a
    // different answer, and the pane words them differently.
    _state.entityLinks = Object.keys(stashIdMap).length;
    selectQueryBoxes(boxes, settings, stashIdMap);
    const box = _state.queryBoxes[0];
    const stashIds = box ? _state.boxStashIds[box.endpoint] : [];
    if (!box || !stashIds?.length) {
      // Nothing on an enabled source carries this entity: the tab is the empty
      // grid the renderer draws for any list with no rows.
      _state.viewState = "";
      requestTabRepaint();
      return;
    }

    // "Missing" is reconciled by the catalogue read itself (the server reads
    // Stash's own links before selecting rows), so the page needs no extra
    // round trip here.

    // The store's rows first: the tab paints what it already holds while the
    // fresh read (the mirrors and the source head) runs behind the status
    // line. An answer with no rows leaves the loading panel where it is.
    await loadTabPage(1, { quick: true });
    if (stale()) return;
    if (_state.cachedMissing.length > 0) {
      _state.viewState = "content";
      _state.refreshing = true;
      requestTabRepaint();
    }

    // The read refreshed the ownership mirror and counted the entity in the
    // same pass, and its window carries the pager's numbers; a failed owned
    // count shows as `?` but cannot change the reach server-side.
    await loadTabPage(1);
    if (stale()) return;
    _state.refreshing = false;
    _state.refreshFailed = false;

    // The local is read after the read above; TypeScript narrowed the field
    // to the null it was reset to and does not see the load write it back.
    const answered = _state.tabWindow as { reach: number } | null;
    _state.viewState =
      (answered?.reach ?? 0) === 0 && _state.cachedMissing.length === 0
        ? "empty"
        : "content";
    requestTabRepaint();
    // An address that named a page (`&p=5`) gets it now that the first read
    // has said how much of the list is stored.
    await applyPendingPage();
  } catch (error) {
    if (stale()) return;
    console.error("[SDL] catalog read failed:", error);
    _state.refreshing = false;
    if (_state.viewState === "content" && _state.cachedMissing.length > 0) {
      // The rows on screen survive a failed refresh: the status line says so
      // and offers the retry, while the reason goes to the toast. Setting
      // `loadError` here would take the grid away for the error panel.
      _state.refreshFailed = true;
      toast(
        t("dp.pager.refreshFailedToast", {
          message: pluginErrorMessage(error),
        }),
        { variant: "danger" }
      );
    } else {
      _state.loadError = (error as Error | null)?.message ?? String(error);
      _state.viewState = "fatal";
    }
    requestTabRepaint();
  }
}

/**
 * Re-read the tab's list while its rows stay on screen.
 *
 * The retry beside a failed refresh. A tab with no rows is a cold load and
 * takes the ordinary path.
 */
export async function refreshTab(): Promise<void> {
  if (_state.viewState !== "content" || _state.cachedMissing.length === 0) {
    await loadMissingScenes();
    return;
  }
  const seq = ++loadSeq;
  _state.loadGeneration += 1;
  const stale = (): boolean => seq !== loadSeq;
  _state.refreshing = true;
  _state.refreshFailed = false;
  requestTabRepaint();
  try {
    await loadTabPage(_state.currentPage);
    if (!stale()) clampPageToReach();
  } catch (error) {
    if (stale()) return;
    _state.refreshFailed = true;
    toast(
      t("dp.pager.refreshFailedToast", {
        message: pluginErrorMessage(error),
      }),
      { variant: "danger" }
    );
  } finally {
    if (!stale()) {
      _state.refreshing = false;
      requestTabRepaint();
    }
  }
}

function applyEntity(performer: LocalEntity): Record<string, string[]> {
  const stashIdMap: Record<string, string[]> = {};
  for (const link of performer.stash_ids ?? []) {
    if (!link.endpoint || !link.stash_id) continue;
    const endpoint = link.endpoint.toLowerCase();
    const id = String(link.stash_id);
    const ids = stashIdMap[endpoint] ?? [];
    if (!ids.includes(id)) ids.push(id);
    stashIdMap[endpoint] = ids;
  }
  return stashIdMap;
}

function selectQueryBoxes(
  boxes: StashBox[],
  settings: PluginSettings,
  stashIdMap: Record<string, string[]>
): void {
  // The sources that carry this entity, in the settings' order. The address's
  // own choice wins, then this browser tab's pick, then the first enabled one
  // — the same three layers the Discover page uses.
  const links = Object.entries(stashIdMap).flatMap(([endpoint, ids]) =>
    ids.map((stash_id) => ({ endpoint, stash_id }))
  );
  const candidates = entitySources(links, boxes, settings, boxNameForEndpoint);
  _state.sourceOptions = candidates;
  const chosen = pickEntitySource(
    candidates,
    _state.pageEndpoint,
    sessionSource()
  );
  _state.sourceEndpoint = chosen?.endpoint ?? "";

  // One source per tab (v20: a row belongs to one source).
  _state.queryBoxes = chosen
    ? boxes.filter((box) => box.endpoint === chosen.endpoint).slice(0, 1)
    : [];
  const boxStashIds: Record<string, string[]> = {};
  if (chosen) boxStashIds[chosen.endpoint] = chosen.boxIds;
  _state.boxStashIds = boxStashIds;
}

/**
 * Change page; a page not stored yet is fetched on demand.
 *
 * One read is in flight at a time. A click while it runs only records where
 * the reader ended up; that page is read when the current one returns. Firing
 * every click instead would ask the source for the same pages twice (the
 * `stream_state` a second request reads is the one the first has not written
 * yet) and could apply the answers out of order, leaving the cards of one page
 * under the number of another.
 */
export async function goToPage(pageNum: number): Promise<void> {
  const total = missingPageCount();
  const next = Math.min(Math.max(1, pageNum), Math.max(1, total));
  if (next === _state.currentPage) return;
  _state.currentPage = next;
  syncPageUrl();
  requestTabRepaint();
  await queuePageRead(next);
}

/**
 * A page an address asked for (`&p=5`), applied once the first read answers.
 *
 * Only a page the stored rows already cover opens without a source request;
 * one past them is what "next" is for, so the address is clamped to the
 * furthest page the store can answer and rewritten to say so.
 */
export async function applyPendingPage(): Promise<void> {
  const wanted = _state.pendingPage;
  _state.pendingPage = null;
  if (wanted !== null && wanted > 1) {
    const target = Math.min(wanted, knownPageCount());
    if (target > 1) await goToPage(target);
  }
  // The address is re-asserted either way: Stash's router may have replaced a
  // deep link's own URL while the page was being read.
  syncPageUrl();
}

/** The tab's address, page included: `?tab=discover&p=5`. */
function syncPageUrl(): void {
  // The tab only owns the address while it is the pane on screen. The count
  // read runs before it is opened (the badge), and rewriting the address then
  // would drag the reader off the native tab they are on.
  if (!_state.tabActive) return;
  const base = discoverPathBase(_state.entityType, _state.performerId);
  if (!base) return;
  const target = withCriteriaParams(
    withSearchParam(
      withSortParams(
        withEndpointParam(
          discoverPageUrl(base, _state.currentPage),
          _state.pageEndpoint
        ),
        {
          key: _state.sortKey,
          dir: _state.sortDir === "ASC" ? "asc" : "desc",
          seed: _state.sortSeed,
        },
        DATE_DESC
      ),
      _state.searchQuery
    ),
    _state.criteria
  );
  replaceUrlSilently(target);
}

/**
 * The page-level source switch: the address names the source, then the tab
 * re-reads this entity from it. Nothing new is stored — the counts, the
 * stream state and the Scan scope are per source.
 */
export async function setSource(endpoint: string): Promise<void> {
  const wanted = String(endpoint ?? "").trim();
  if (!wanted) return;
  if (!_state.sourceOptions.some((option) => option.endpoint === wanted)) {
    return;
  }
  if (_state.pageEndpoint === wanted) return;
  _state.pageEndpoint = wanted;
  syncPageUrl();
  await loadMissingScenes();
}

/** The page the reader asked for while another was still being read. */
let pendingPage: number | null = null;

/**
 * Keep the page inside the reach, and the address with it.
 *
 * A read can shrink the reach — an empty page proves where the list ends —
 * so a page number above the last one would draw "page 16 of 15".
 */
function clampPageToReach(): void {
  const lastPage = missingPageCount();
  if (_state.currentPage > lastPage) {
    _state.currentPage = lastPage;
    syncPageUrl();
  }
}

async function queuePageRead(page: number): Promise<void> {
  if (_state.pageLoading) {
    pendingPage = page;
    return;
  }
  pendingPage = null;
  _state.pageLoading = true;
  _state.loadError = "";
  requestTabRepaint();
  try {
    await loadTabPage(page);
  } catch (error) {
    console.error("[SDL] page read failed:", error);
    _state.loadError = (error as Error | null)?.message ?? String(error);
  } finally {
    _state.pageLoading = false;
  }
  clampPageToReach();
  const next = pendingPage;
  pendingPage = null;
  // A click while the read ran recorded where the reader ended up; that page
  // is read now, in order.
  // The read may have proved the queued page is past the list's end; asking
  // for it would only read another empty page and repaint.
  if (next !== null && next !== page && next <= missingPageCount()) {
    await queuePageRead(next);
    return;
  }
  requestTabRepaint();
}

/** Change the page size, returning to the first page. */
export async function changePerPage(newPerPage: number): Promise<void> {
  _state.perPage = Math.min(
    Math.max(1, Math.trunc(newPerPage) || 1),
    MAX_PAGE_SIZE
  );
  _state.currentPage = 1;
  syncPageUrl();
  await queuePageRead(1);
  requestTabRepaint();
}

/**
 * The toolbar toggle: hide scenes that are not released yet (the default) or
 * include them. The read itself carries the filter, so both the paged and the
 * fully-stored modes have to be asked again.
 */
/**
 * Fill a criterion the address does not name with the toolbar's choice.
 *
 * The address's criteria are the list's whole filter, and a shared link or a
 * captured deep link already carries the reader's choices. Only the missing
 * entries are seeded: re-encoding all three from the display scalars would
 * collapse a multi-valued set (upcoming-only became both ends, a two-state
 * selection became its first value) and silently change the shared list.
 */
export function seedSceneCriteriaFromSession(): void {
  // A list the reader cleared keeps its empty criteria: seeding here would
  // put the session pick and the saved answers back over the bare `c=`.
  if (criteriaCleared(_state.criteria)) return;
  const model = seedSceneCriteria(
    filterFromPage({ criteria: _state.criteria }, FilmListFilterOptions),
    {
      includeUpcoming: !_state.releasedOnly,
      sceneState: _state.sceneState,
      showOwned: _state.includeOwned,
    }
  );
  _state.criteria = model.criteriaQueryParams();
}

/** The toolbar's three choices, read back off the address's criteria. */
export function syncSceneStateFromCriteria(): void {
  const film = filterFromPage(
    { criteria: _state.criteria },
    FilmListFilterOptions
  );
  // A deep link that names no criteria is a fresh list: the saved defaults
  // answer. Only an address with criteria (or the cleared marker) is the
  // reader's own, and there an absent entry is the widest answer.
  const seeded = criteriaSeeded(_state.criteria);
  const read = readSceneCriteria(
    film,
    {
      includeUpcoming: false,
      sceneState: _state.sceneState,
      showOwned: _state.includeOwned,
    },
    seeded
  );
  // A shape the control cannot draw keeps the last value it drew (the state
  // field) and only marks itself frozen; a drawable one replaces it.
  const released = releasedShape(film);
  const owned = ownedShape(film);
  const state = sceneStateShape(film, _state.sceneState ?? "normal", seeded);
  if (released.representable) _state.releasedOnly = released.value;
  _state.releasedFrozen = !released.representable;
  if (owned.representable) _state.includeOwned = owned.value;
  _state.ownedFrozen = !owned.representable;
  if (state.representable) _state.sceneState = state.value;
  _state.sceneStateFrozen = !state.representable;
  _state.cacheOnly = read.cacheOnly;
}

/** Rewrite the list's window/state/cache criteria, keeping the dialog's. */
function writeSceneCriteria(
  mutate: (model: ListFilterModel) => ListFilterModel
): void {
  let model = filterFromPage(
    { criteria: _state.criteria },
    FilmListFilterOptions
  );
  model = mutate(model);
  _state.criteria = model.criteriaQueryParams();
}

/**
 * The library half of the list: both halves, or the missing half only.
 *
 * The criterion is the page layer and the stored read; a change restarts at
 * page 1 and the address follows.
 */
export async function setIncludeOwned(value: boolean): Promise<void> {
  // A frozen switch shows a remembered value; pressing it writes that value
  // even when the scalar already matches, which repairs the criterion.
  if (!_state.ownedFrozen && _state.includeOwned === value) return;
  _state.ownedFrozen = false;
  const model = setLibraryIncludeOwned(
    filterFromPage({ criteria: _state.criteria }, FilmListFilterOptions),
    value
  );
  _state.criteria = model.criteriaQueryParams();
  _state.includeOwned = value;
  _state.currentPage = 1;
  syncPageUrl();
  requestTabRepaint();
  try {
    await queuePageRead(1);
  } catch (error) {
    console.error("[SDL] library filter failed:", error);
    _state.loadError = (error as Error | null)?.message ?? String(error);
  }
  requestTabRepaint();
}

export async function setReleasedOnly(value: boolean): Promise<void> {
  // A frozen switch shows a remembered value; pressing it writes that value
  // even when the scalar already matches, which repairs the criterion.
  if (!_state.releasedFrozen && _state.releasedOnly === value) return;
  _state.releasedFrozen = false;
  _state.releasedOnly = value;
  // The toolbar toggle is the page layer: it rewrites the `released`
  // criterion and is forgotten with the page.
  writeSceneCriteria((model) =>
    setReleasedValues(model, value ? ["released"] : [])
  );
  _state.currentPage = 1;
  syncPageUrl();
  requestTabRepaint();
  try {
    await queuePageRead(1);
  } catch (error) {
    console.error("[SDL] released-only toggle failed:", error);
    _state.loadError = (error as Error | null)?.message ?? String(error);
  }
  requestTabRepaint();
}

/**
 * Set the list's sort (config/sort): the page layer of this tab.
 *
 * The choice rides in the address and is forgotten with the tab. Anything but
 * the source's own date-descending order reads stored rows, so the list
 * re-reads page 1 from the store (the cache switch shows why).
 */
export async function setSort(key: SortKey, dir: SortDir): Promise<void> {
  const upper: "ASC" | "DESC" = dir === "asc" ? "ASC" : "DESC";
  const sameChoice = _state.sortKey === key && _state.sortDir === upper;
  // Picking random again draws a new seed — that is the reshuffle.
  if (sameChoice && key !== "random") return;
  _state.sortKey = key;
  _state.sortDir = upper;
  _state.sortSeed = key === "random" ? randomSeed() : 0;
  _state.currentPage = 1;
  syncPageUrl();
  requestTabRepaint();
  try {
    await queuePageRead(1);
  } catch (error) {
    console.error("[SDL] sort change failed:", error);
    _state.loadError = (error as Error | null)?.message ?? String(error);
  }
  requestTabRepaint();
}

/**
 * The filter dialog applied: write the model back and re-read page 1.
 *
 * The criteria join the page layer the other filters already use — address,
 * page 1, and a read. A criterion makes the read cache-only (the backend
 * enforces the same rule), so the list answers from stored rows.
 *
 * Every page is read from the store, so the flag only has to go: the read
 * answers the new list's reach.
 */
export async function applySceneFilter(next: ListFilterModel): Promise<void> {
  const page = filterToPage(next);
  // A list the reader clears stays cleared: the bare `c=` marker says so in
  // the address (through a reload), so the read answers without a window, a
  // state or a library half instead of seeding the settings back.
  _state.criteria = page.criteria.length ? page.criteria : [""];
  _state.searchQuery = page.search;
  // The toolbar draws the three choices back off the criteria; a shape the
  // quick control cannot draw keeps its previous value (see the sync).
  syncSceneStateFromCriteria();
  _state.currentPage = 1;
  syncPageUrl();
  requestTabRepaint();
  try {
    await queuePageRead(1);
  } catch (error) {
    console.error("[SDL] filter change failed:", error);
    _state.loadError = (error as Error | null)?.message ?? String(error);
  }
  requestTabRepaint();
}

/** The toolbar's "scan the whole filmography" action. */
/**
 * Ask Stash to run `Scan` for this entity. The task stores the whole
 * filmography; the tab unlocks search and sort once it has finished.
 */
/**
 * The activation path: ask whether the head still stands.
 *
 * `confirmTabHead` decides that (one stream read; a source request only when
 * the refresh interval has run out). When it did, the list on screen was read
 * against a head that has since moved — the local copy is reloaded whole, the
 * paged list re-read at the page it is on.
 */
export async function confirmTabHeadOnShow(): Promise<void> {
  if (!_state.performerId) return;
  try {
    const refreshed = await confirmTabHead();
    if (!refreshed) return;
    await loadTabPage(_state.currentPage);
    clampPageToReach();
    requestTabRepaint();
  } catch {
    // A head check that fails is not a failed tab: what is on screen stands.
  }
}

export async function scanEntity(): Promise<void> {
  const box = _state.queryBoxes[0];
  const stashIds = box ? _state.boxStashIds[box.endpoint] : [];
  if (!box || !stashIds?.length) return;
  try {
    await runPluginTask("Scan", {
      scope: scanScope(box.endpoint, _state.entityType, stashIds),
    });
    toast(t("tab.scan.started"));
  } catch (error) {
    toast(String((error as Error)?.message ?? error), { variant: "danger" });
  }
}

/**
 * "Scan for new releases": the TTL refresh, asked for now.
 *
 * The backend clears the stream's clock and walks the head until a page holds
 * a row the store already knows, so a quiet day costs one source request.
 * Unlike `Scan` — a queued task over the whole filmography — this answers on
 * the spot, and the list restarts at page 1: new rows land at the head, which
 * is where a reader who just asked looks. A full scan holding the stream's
 * lock is answered by the backend rather than queued behind, and says so.
 */
export async function scanLatest(): Promise<void> {
  const box = _state.queryBoxes[0];
  const stashIds = box ? _state.boxStashIds[box.endpoint] : [];
  if (!box || !stashIds?.length) return;
  try {
    const result = await catalogLatest({
      endpoint: box.endpoint,
      stream: entityStream(_state.entityType, stashIds),
    });
    if (!result?.ok) {
      toast(t("tab.scan.locked"));
      return;
    }
    toast(
      t("tab.scan.latestDone", {
        pages: result.pages,
        added: result.added,
      })
    );
    // The head may have grown: the read that follows answers a fresh window.
    _state.currentPage = 1;
    syncPageUrl();
    requestTabRepaint();
    await queuePageRead(1);
    requestTabRepaint();
  } catch (error) {
    toast(String((error as Error)?.message ?? error), { variant: "danger" });
  }
}

/**
 * The toolbar's tri-state cycle: normal → wanted → ignored → normal.
 *
 * A page-layer value: it goes into the address and is forgotten with the
 * page, so a reload brings back the same list and leaving the tab keeps
 * nothing. Every state re-reads, because the filter is part of the catalog
 * query — a page of the old list filtered here would be a lie about counts.
 */
export async function setSceneState(next: SceneStateFilter): Promise<void> {
  // A frozen button shows a remembered state; pressing it writes that state
  // even when the scalar already matches, which repairs the criterion.
  if (!_state.sceneStateFrozen && _state.sceneState === next) return;
  _state.sceneStateFrozen = false;
  // An explicit page value, even when it happens to equal the session pick or
  // the default: the address is the layer the click belongs to.
  _state.sceneState = next;
  writeSceneCriteria((model) => setSceneStateValues(model, [next]));
  _state.currentPage = 1;
  syncPageUrl();
  requestTabRepaint();
  try {
    await queuePageRead(1);
  } catch (error) {
    console.error("[SDL] scene filter failed:", error);
    _state.loadError = (error as Error | null)?.message ?? String(error);
  }
  requestTabRepaint();
}

/** Re-read the catalog (the notice strip's retry, a refresh). */
export async function retryLoad(): Promise<void> {
  // A page turn that failed retries that page; only a failure on page 1 (or
  // a fresh tab) restarts the list.
  if (_state.loadError && _state.currentPage > 1) {
    _state.loadError = "";
    await queuePageRead(_state.currentPage);
    return;
  }
  await loadMissingScenes();
}

/**
 * Commit a toolbar search: the page layer, page 1, and a re-read.
 *
 * The query rides in the address and is forgotten with the tab. A source has
 * no search, so a searched tab reads the cache: `tabCacheOnly` includes it and
 * the first page comes from the store.
 */
export async function setSearchQuery(query: string): Promise<void> {
  const next = String(query ?? "").trim();
  if (_state.searchQuery === next) return;
  _state.searchQuery = next;
  _state.currentPage = 1;
  syncPageUrl();
  requestTabRepaint();
  try {
    await queuePageRead(1);
  } catch (error) {
    console.error("[SDL] search failed:", error);
    _state.loadError = (error as Error | null)?.message ?? String(error);
  }
  requestTabRepaint();
}

/** Card size is a reading preference; it never re-queries. */
export function setZoom(zoom: number): void {
  _state.zoom = zoom;
  requestTabRepaint();
}
