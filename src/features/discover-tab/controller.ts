/**
 * The tab's controller: load, paging, and the small view actions.
 *
 * The tab is one source's view of one entity. Opening it reads two counts
 * (what the source lists, what the library already owns) and one page; deeper
 * pages are fetched on demand and stored, so paging back is local.
 */
import { type StashBox, getStashBoxes } from "@/data/source-rows";
import {
  sceneLibraryIncluded,
  releasedOnlyOf,
  sceneFilterValues,
  sceneStateOf,
} from "@/config/list-preferences";
import type { SceneStateFilter } from "@/config/scene-state";
import { FilmListFilterOptions } from "@/native/models/list-filter/scenes";
import {
  setIncludeOwned as setLibraryIncludeOwned,
  setReleasedValues,
  setSceneStateValues,
} from "@/features/filter/criteria";
import {
  criteriaSeeded,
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
  type SortDir,
  type SortKey,
} from "@/config/sort";
import { searchFromSearch } from "@/config/search";
import type { ListFilterModel } from "@/native/models/list-filter/filter";
import {
  criteriaCleared,
  criteriaFromSearch,
  filterToPage,
  filterFromPage,
} from "@/features/filter/host";
import {
  type PluginSettings,
  readPluginSettings,
} from "@/config/plugin-settings";
import { entitySources, pickEntitySource } from "@/config/source-order";
import { sessionSource } from "@/stores/session-source";
import { t, tn } from "@/lib/i18n";
import { boxNameForEndpoint } from "@/lib/box-name";
import { catalogLatest } from "@/api/catalog";
import { runPluginTask, scanScope, waitPluginTask } from "@/api/tasks";
import { pluginErrorMessage } from "@/api/plugin-op";
import { toast } from "@/ui/toast";
import {
  MAX_PAGE_SIZE,
  sessionState,
} from "@/features/discover-tab/state/session";
import { syncTabUrl } from "@/features/discover-tab/state/url";
import {
  type LocalEntity,
  LOCAL_LOADERS,
  loadLocalPerformer,
} from "./data/local";
import { requestTabRepaint } from "./data/runtime";
import { entityStream } from "@/data/entity-works";
import { tabPages, tabTarget } from "./data/sources";

/**
 * Which read is the current one.
 *
 * A load is several round trips; an entity change (or a second load, a retry
 * or a source switch) must make the older one's answer unusable. Every read
 * captures `loadGeneration` and checks it before writing; one counter is
 * enough because every writer bumps the same one.
 */
export function invalidateTabLoads(): void {
  sessionState.loadGeneration += 1;
  tabPages.reset();
}

/** Reads what the catalog has for the current entity, one page at a time. */
export async function loadMissingScenes(): Promise<void> {
  const performerId = sessionState.performerId;
  if (!performerId) return;
  const startType = sessionState.entityType;
  const generation = ++sessionState.loadGeneration;
  // The load may not write into a different entity's state: every write below
  // sits behind one of these checks.
  const stale = (): boolean =>
    generation !== sessionState.loadGeneration ||
    sessionState.performerId !== performerId ||
    sessionState.entityType !== startType;

  sessionState.loadInitiated = true;
  sessionState.loadError = "";
  sessionState.currentPage = 1;
  sessionState.cachedMissing = [];
  sessionState.searchQuery = "";
  sessionState.filteredCount = 0;
  sessionState.tabOwnedFailed = false;
  sessionState.entityLinks = 0;
  sessionState.pageLoading = false;
  sessionState.refreshing = false;
  sessionState.refreshFailed = false;
  // The pane shows Stash's loading panel until this read answers (or fails).
  sessionState.viewState = "loading";
  // Everything the previous list taught the pager (its window and whether it
  // was stored whole) belongs to that list.
  tabPages.reset();

  requestTabRepaint();

  try {
    const [performer, boxes, settings] = await Promise.all([
      (LOCAL_LOADERS[sessionState.entityType] ?? loadLocalPerformer)(
        performerId
      ),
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
    sessionState.criteria = criteriaFromSearch(search);
    // The session pick and the setting seed only the entries the address does
    // not name; a shared link keeps its own (see `scene-criteria`). The bare
    // `c=` marker is the reader clearing the list: nothing is seeded then,
    // and the marker stays in the address so a reload stays cleared too.
    const cleared = criteriaCleared(sessionState.criteria);
    const defaults = sceneFilterValues(settings);
    let film = filterFromPage(
      { criteria: sessionState.criteria },
      FilmListFilterOptions
    );
    if (!cleared) {
      film = seedSceneCriteria(film, defaults);
      sessionState.criteria = film.criteriaQueryParams();
    }
    // A first paint with a criterion the quick control cannot draw shows the
    // settings' default; a representable one is the list's own truth.
    const released = releasedShape(film);
    const owned = ownedShape(film);
    const state = sceneStateShape(
      film,
      sceneStateOf(defaults.states) ?? "normal",
      true
    );
    sessionState.releasedOnly = released.representable
      ? released.value
      : releasedOnlyOf(defaults.released);
    sessionState.releasedFrozen = !released.representable;
    sessionState.includeOwned = owned.representable
      ? owned.value
      : sceneLibraryIncluded(defaults.library);
    sessionState.ownedFrozen = !owned.representable;
    sessionState.sceneState = state.representable
      ? state.value
      : (sceneStateOf(defaults.states) ?? "normal");
    sessionState.sceneStateFrozen = !state.representable;
    // The address carries the criteria once they are seeded; a reload or a
    // shared link then opens the same list.
    if (sessionState.tabActive) syncTabUrl();
    // The sort is this page's own: the address names it, or the list opens at
    // date-descending. `hot` belongs to the Discover ranking, not the tab.
    const sortFromAddress = sortFromSearch(search);
    const tabSort =
      sortFromAddress && sortFromAddress.key !== "hot"
        ? sortFromAddress
        : DATE_DESC;
    sessionState.sortKey = tabSort.key;
    sessionState.sortDir = tabSort.dir === "asc" ? "ASC" : "DESC";
    sessionState.sortSeed = tabSort.seed ?? 0;
    // The search is this page's own as well: the address names it, or the tab
    // opens with an empty query.
    sessionState.searchQuery = searchFromSearch(search) ?? "";

    if (!performer) {
      throw new Error(
        t("sdl.entities.error.notFound", {
          entity: tn(sessionState.entityType),
        })
      );
    }

    const stashIdMap = applyEntity(performer);
    // The entity's own links, before the settings have a say: zero is "this
    // page cannot be asked", while links that no enabled source matches is a
    // different answer, and the pane words them differently.
    sessionState.entityLinks = Object.keys(stashIdMap).length;
    selectQueryBoxes(boxes, settings, stashIdMap);
    if (!tabTarget()) {
      // Nothing on an enabled source carries this entity: the tab is the empty
      // grid the renderer draws for any list with no rows.
      sessionState.viewState = "";
      requestTabRepaint();
      return;
    }

    // "Missing" is reconciled by the catalogue read itself (the server reads
    // Stash's own links before selecting rows), so the page needs no extra
    // round trip here.

    // The store's rows first: the tab paints what it already holds while the
    // fresh read (the mirrors and the source head) runs behind the status
    // line. An answer with no rows leaves the loading panel where it is.
    // The loader's catch owns a failed read: a first paint that cannot answer
    // is a fatal tab, and a failed fresh read keeps the quick rows. Rethrow
    // out of the machine's default handler so that branch still runs.
    await tabPages.firstPaint({
      error: (failure) => {
        throw failure;
      },
    });
    if (stale()) return;
    if (sessionState.cachedMissing.length > 0) {
      sessionState.viewState = "content";
      sessionState.refreshing = true;
      requestTabRepaint();
    }

    // The read refreshed the ownership mirror and counted the entity in the
    // same pass, and its window carries the pager's numbers; a failed owned
    // count shows as `?` but cannot change the reach server-side.
    await tabPages.refresh({
      quiet: true,
      error: (failure) => {
        throw failure;
      },
    });
    if (stale()) return;
    sessionState.refreshing = false;
    sessionState.refreshFailed = false;

    const answered = tabPages.currentWindow;
    sessionState.viewState =
      (answered?.reach ?? 0) === 0 && sessionState.cachedMissing.length === 0
        ? "empty"
        : "content";
    requestTabRepaint();
    // An address that named a page (`&p=5`) gets it now that the first read
    // has said how much of the list is stored.
    await applyPendingPage();
  } catch (error) {
    if (stale()) return;
    console.error("[SDL] catalog read failed:", error);
    sessionState.refreshing = false;
    if (
      sessionState.viewState === "content" &&
      sessionState.cachedMissing.length > 0
    ) {
      // The rows on screen survive a failed refresh: the status line says so
      // and offers the retry, while the reason goes to the toast. Setting
      // `loadError` here would take the grid away for the error panel.
      sessionState.refreshFailed = true;
      toast(
        t("sdl.general.failed", {
          subject: t("sdl.general.refresh"),
          message: pluginErrorMessage(error),
        }),
        { variant: "danger" }
      );
    } else {
      sessionState.loadError =
        (error as Error | null)?.message ?? String(error);
      sessionState.viewState = "fatal";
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
  if (
    sessionState.viewState !== "content" ||
    sessionState.cachedMissing.length === 0
  ) {
    await loadMissingScenes();
    return;
  }
  sessionState.loadGeneration += 1;
  sessionState.refreshing = true;
  sessionState.refreshFailed = false;
  requestTabRepaint();
  try {
    // A stored turn may answer this read; the rows stay either way, and the
    // failure belongs to the status line, not the grid.
    await tabPages.refresh({
      force: false,
      quiet: true,
      error: (failure) => {
        sessionState.refreshFailed = true;
        toast(
          t("sdl.general.failed", {
            subject: t("sdl.general.refresh"),
            message: pluginErrorMessage(failure),
          }),
          { variant: "danger" }
        );
      },
    });
  } finally {
    sessionState.refreshing = false;
    requestTabRepaint();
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
  sessionState.sourceOptions = candidates;
  const chosen = pickEntitySource(
    candidates,
    sessionState.pageEndpoint,
    sessionSource()
  );
  sessionState.sourceEndpoint = chosen?.endpoint ?? "";

  // One source per tab (v20: a row belongs to one source).
  sessionState.queryBoxes = chosen
    ? boxes.filter((box) => box.endpoint === chosen.endpoint).slice(0, 1)
    : [];
  const boxStashIds: Record<string, string[]> = {};
  if (chosen) boxStashIds[chosen.endpoint] = chosen.boxIds;
  sessionState.boxStashIds = boxStashIds;
}

/**
 * Change page; the page machine serialises the reads.
 *
 * A click while one runs only records where the reader ended up; that page is
 * read when the current one returns, so the source is never asked twice for
 * pages it is about to store anyway.
 */
export async function goToPage(pageNum: number): Promise<void> {
  await tabPages.turnTo(pageNum);
  requestTabRepaint();
}

/**
 * A page an address asked for (`&p=5`), applied once the first read answers.
 *
 * Only a page the stored rows already cover opens without a source request;
 * one past them is what "next" is for, so the address is clamped to the
 * furthest page the store can answer and rewritten to say so.
 */
export async function applyPendingPage(): Promise<void> {
  // The machine keeps the wanted page (the address may name one); it applies
  // it once the first read has answered, clamped to the pages the store
  // covers.
  await tabPages.applyPendingPage();
  // The address is re-asserted either way: Stash's router may have replaced a
  // deep link's own URL while the page was being read.
  syncTabUrl();
}

/**
 * The page-level source switch: the address names the source, then the tab
 * re-reads this entity from it. Nothing new is stored — the counts, the
 * stream state and the Scan scope are per source.
 */
export async function setSource(endpoint: string): Promise<void> {
  const wanted = String(endpoint ?? "").trim();
  if (!wanted) return;
  if (
    !sessionState.sourceOptions.some((option) => option.endpoint === wanted)
  ) {
    return;
  }
  if (sessionState.pageEndpoint === wanted) return;
  sessionState.pageEndpoint = wanted;
  syncTabUrl();
  await loadMissingScenes();
}

/**
 * Commit a page-layer change: the list restarts at page 1, the address says
 * so, and that page is read. Every toolbar control that changes the list's
 * question (filter, sort, search, source, page size) ends here, so they
 * cannot drift on which of those steps they perform.
 */
async function reloadFirstPage(): Promise<void> {
  // Page 1, the address, and the read: the machine writes the number, reads
  // the page and records a failure for the notice strip's retry.
  await tabPages.restart();
  requestTabRepaint();
}

/** Change the page size, returning to the first page. */
export async function changePerPage(newPerPage: number): Promise<void> {
  sessionState.perPage = Math.min(
    Math.max(1, Math.trunc(newPerPage) || 1),
    MAX_PAGE_SIZE
  );
  await reloadFirstPage();
}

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
  if (criteriaCleared(sessionState.criteria)) return;
  const model = seedSceneCriteria(
    filterFromPage({ criteria: sessionState.criteria }, FilmListFilterOptions),
    {
      released: sessionState.releasedOnly ? ["released"] : [],
      states: sessionState.sceneState ? [sessionState.sceneState] : [],
      library: sessionState.includeOwned ? [] : ["missing"],
    }
  );
  sessionState.criteria = model.criteriaQueryParams();
}

/** The toolbar's three choices, read back off the address's criteria. */
export function syncSceneStateFromCriteria(): void {
  const film = filterFromPage(
    { criteria: sessionState.criteria },
    FilmListFilterOptions
  );
  // A deep link that names no criteria is a fresh list: the saved defaults
  // answer. Only an address with criteria (or the cleared marker) is the
  // reader's own, and there an absent entry is the widest answer.
  const seeded = criteriaSeeded(sessionState.criteria);
  // A shape the control cannot draw keeps the last value it drew (the state
  // field) and only marks itself frozen; a drawable one replaces it.
  const released = releasedShape(film);
  const owned = ownedShape(film);
  const state = sceneStateShape(
    film,
    sessionState.sceneState ?? "normal",
    seeded
  );
  if (released.representable) sessionState.releasedOnly = released.value;
  sessionState.releasedFrozen = !released.representable;
  if (owned.representable) sessionState.includeOwned = owned.value;
  sessionState.ownedFrozen = !owned.representable;
  if (state.representable) sessionState.sceneState = state.value;
  sessionState.sceneStateFrozen = !state.representable;
}

/** Rewrite the list's window/state/cache criteria, keeping the dialog's. */
function writeSceneCriteria(
  mutate: (model: ListFilterModel) => ListFilterModel
): void {
  let model = filterFromPage(
    { criteria: sessionState.criteria },
    FilmListFilterOptions
  );
  model = mutate(model);
  sessionState.criteria = model.criteriaQueryParams();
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
  if (!sessionState.ownedFrozen && sessionState.includeOwned === value) return;
  sessionState.ownedFrozen = false;
  writeSceneCriteria((model) => setLibraryIncludeOwned(model, value));
  sessionState.includeOwned = value;
  await reloadFirstPage();
}

/**
 * The toolbar's released toggle: hide scenes that are not released yet (the
 * default) or include them.
 *
 * The choice is the page layer: it rewrites the `released` criterion, rides
 * in the address, and the read that follows carries it.
 */
export async function setReleasedOnly(value: boolean): Promise<void> {
  // A frozen switch shows a remembered value; pressing it writes that value
  // even when the scalar already matches, which repairs the criterion.
  if (!sessionState.releasedFrozen && sessionState.releasedOnly === value)
    return;
  sessionState.releasedFrozen = false;
  sessionState.releasedOnly = value;
  writeSceneCriteria((model) =>
    setReleasedValues(model, value ? ["released"] : [])
  );
  await reloadFirstPage();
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
  const sameChoice =
    sessionState.sortKey === key && sessionState.sortDir === upper;
  // Picking random again draws a new seed — that is the reshuffle.
  if (sameChoice && key !== "random") return;
  sessionState.sortKey = key;
  sessionState.sortDir = upper;
  sessionState.sortSeed = key === "random" ? randomSeed() : 0;
  await reloadFirstPage();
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
  sessionState.criteria = page.criteria.length ? page.criteria : [""];
  sessionState.searchQuery = page.search;
  // The toolbar draws the three choices back off the criteria; a shape the
  // quick control cannot draw keeps its previous value (see the sync).
  syncSceneStateFromCriteria();
  await reloadFirstPage();
}

/**
 * The activation path: ask whether the head still stands.
 *
 * `confirmTabHead` decides that (one stream read; a source request only when
 * the refresh interval has run out). When it did, the list on screen was read
 * against a head that has since moved — the local copy is reloaded whole, the
 * paged list re-read at the page it is on.
 */
export async function confirmTabHeadOnShow(): Promise<void> {
  if (!sessionState.performerId) return;
  try {
    const refreshed = await tabPages.confirmHead();
    if (!refreshed) return;
    // The head moved; read the page on screen against the new window. Rows
    // stay while it runs, and a failure here is not a failed tab.
    await tabPages.refresh({
      force: false,
      quiet: true,
      error: () => undefined,
    });
    requestTabRepaint();
  } catch {
    // A head check that fails is not a failed tab: what is on screen stands.
  }
}

/**
 * Ask Stash to run `Scan` for this entity: the toolbar's "whole filmography"
 * action. The task stores the whole filmography; search and sort then answer
 * from the store.
 */
export async function scanEntity(): Promise<void> {
  const found = tabTarget();
  if (!found) return;
  const { endpoint } = found.box;
  const stashIds = found.stashIds;
  const subject = t("sdl.discoverTab.scan.full");
  try {
    const jobId = await runPluginTask("Scan", {
      scope: scanScope(endpoint, sessionState.entityType, stashIds),
    });
    if (!jobId) {
      toast(
        t("sdl.general.failed", {
          subject,
          message: t("sdl.discoverTab.scan.failedReason"),
        }),
        { variant: "danger" }
      );
      return;
    }
    toast(t("sdl.discoverTab.scan.started", { scan: subject }));
    const outcome = await waitPluginTask(jobId);
    if (outcome.outcome !== "finished") {
      toast(
        t("sdl.general.failed", {
          subject,
          message: outcome.error || t("sdl.discoverTab.scan.failedReason"),
        }),
        { variant: "danger" }
      );
      return;
    }
    toast(t("sdl.discoverTab.scan.done", { scan: subject }));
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
  const found = tabTarget();
  if (!found) return;
  try {
    toast(
      t("sdl.discoverTab.scan.started", {
        scan: t("sdl.discoverTab.scan.latest"),
      })
    );
    const result = await catalogLatest({
      endpoint: found.box.endpoint,
      stream: entityStream(sessionState.entityType, found.stashIds),
    });
    if (!result?.ok) {
      toast(t("sdl.discoverTab.scan.locked"));
      return;
    }
    toast(
      t("sdl.discoverTab.scan.done", {
        scan: t("sdl.discoverTab.scan.latest"),
        added: result.added,
      })
    );
    // The head may have grown: the read that follows answers a fresh window.
    await reloadFirstPage();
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
  if (!sessionState.sceneStateFrozen && sessionState.sceneState === next)
    return;
  sessionState.sceneStateFrozen = false;
  // An explicit page value, even when it happens to equal the session pick or
  // the default: the address is the layer the click belongs to.
  sessionState.sceneState = next;
  writeSceneCriteria((model) => setSceneStateValues(model, [next]));
  await reloadFirstPage();
}

/** Re-read the catalog (the notice strip's retry, a refresh). */
export async function retryLoad(): Promise<void> {
  // A page turn that failed retries that page; only a failure on page 1 (or
  // a fresh tab) restarts the list.
  if (sessionState.loadError && sessionState.currentPage > 1) {
    sessionState.loadError = "";
    await tabPages.refresh({ force: false });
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
  if (sessionState.searchQuery === next) return;
  sessionState.searchQuery = next;
  await reloadFirstPage();
}

/** Card size is a reading preference; it never re-queries. */
export function setZoom(zoom: number): void {
  sessionState.zoom = zoom;
  requestTabRepaint();
}
