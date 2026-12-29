/**
 * The page's fetch orchestration: which datasets a view needs, the progressive
 * load (every dataset repaints as it arrives), the refresh sweep and the poll
 * that waits for a batch to settle.
 *
 * The page shell owns painting and the source select; both register here, so
 * this module never imports the shell that imports it.
 *
 * Each dataset is one instance of the shared page machine (`@/data/paged-list`):
 * one read at a time, a click made while it runs queued, an answer whose
 * question moved dropped, the server's window as the pager's truth. This
 * module keeps only the view layer — which keys a view needs, what entering
 * one means, and the flags the shell draws.
 */
import { pluginErrorMessage } from "@/api/plugin-op";
import { runPluginTask, syncStatus, waitPluginTask } from "@/api/tasks";
import { t } from "@/lib/i18n";
import { toast } from "@/ui/toast";
import type { PagedApply, PagedPage } from "@/data/paged-list";
import { SceneListController } from "@/data/scene-list-controller";
import {
  getCachedData,
  getDiscoverData,
  getLatestData,
  getSourceSearch,
  getTrendingData,
} from "@/features/scenes/data";
import {
  getCoStarsData,
  getHotStarsData,
  getLocalStarsData,
  getPerformersData,
} from "@/features/performers/data";
import {
  MAX_STREAM_PAGE_SIZE,
  pageSize,
  setPageBoxes,
  setPageDataset,
  setPageQuery,
  toNum,
  usePageStore,
} from "@/features/core/state";
import type { DatasetOptions } from "@/features/core/data/base";
import { invalidateLocalMemos } from "@/features/core/data/source";
import { defaultSortFor, type SortChoice } from "@/config/sort";
import { overviewDataKeys } from "@/config/overview-layout";
import { pluginSettingsSnapshot } from "@/config/plugin-settings";
import type { SearchBy } from "@/config/search";
import { OVERVIEW_LIMIT } from "@/config/overview-layout";
import { sceneModeEnabled } from "@/features/scenes/modes";
import { refreshSyncClock } from "@/features/scenes/sync-clock";

interface DatasetResult {
  boxes?: unknown[];
  [key: string]: unknown;
}

type Dataset = (options: DatasetOptions) => Promise<DatasetResult>;

/** One dataset answer plus the normalized page the machine reads. */
interface FeedPage extends PagedPage {
  result: DatasetResult;
}

const DATASETS: Record<string, Dataset> = {
  subscribed: (options) =>
    getDiscoverData(options) as unknown as Promise<DatasetResult>,
  newest: (options) =>
    getLatestData(options) as unknown as Promise<DatasetResult>,
  trending: (options) =>
    getTrendingData(options) as unknown as Promise<DatasetResult>,
  cached: (options) =>
    getCachedData(options) as unknown as Promise<DatasetResult>,
  performers: (options) =>
    getPerformersData(options) as unknown as Promise<DatasetResult>,
  coStars: (options) =>
    getCoStarsData(options) as unknown as Promise<DatasetResult>,
  hotStars: (options) =>
    getHotStarsData(options) as unknown as Promise<DatasetResult>,
  localStars: (options) =>
    getLocalStarsData(options) as unknown as Promise<DatasetResult>,
  // Read only when the reader submits a term (`submitSearch`), never when the
  // view opens: `viewDataKeys("search")` names no dataset.
  search: (options) =>
    getSourceSearch(options) as unknown as Promise<DatasetResult>,
};

/** The datasets that answer one window of a source list, not the whole thing. */
const PAGED_DATASETS = new Set([
  "subscribed",
  "newest",
  "trending",
  "cached",
  "performers",
  // The search window is paged by the same read: its filters, order and page
  // are the request's, and the source is asked only for a new term.
  "search",
]);

/**
 * The window a paged dataset is read with: the page the list is on, at the
 * page size the toolbar shows.
 *
 * The read and the pager must agree on both numbers, so they come from the
 * same place: `pageSize()` and the list's own page number. The server clamps
 * one call at `MAX_STREAM_PAGE_SIZE` rows, so a larger page size is read in
 * chunks of that.
 */
function windowFor(key: string): {
  page: number;
  offset?: number;
  limit?: number;
} {
  if (!PAGED_DATASETS.has(key)) return { page: 1 };
  const { navigation, query } = usePageStore.getState();
  // The overview's modules are native front-page rows: one carousel window of
  // 25 cards each, whatever page size the list views are set to.
  if (navigation.view === "overview") {
    return { page: 1, offset: 0, limit: OVERVIEW_LIMIT };
  }
  const limit = Math.min(pageSize(), MAX_STREAM_PAGE_SIZE);
  // Only the list on screen is the page the reader turned to: an overview
  // module or an entity header reads the first window, whatever page the
  // feed was left on.
  const page = navigation.view === key ? Math.max(1, toNum(query.page, 1)) : 1;
  return { page, offset: (page - 1) * limit, limit };
}

/**
 * The question a dataset answers: its window and every input the read sees.
 *
 * A page turn moves the window; a filter, a sort or a search moves the
 * question. The machine compares this string; this module uses it only to
 * decide whether an entry may refresh behind the rows.
 */
function signatureOf(key: string): string {
  if (!PAGED_DATASETS.has(key)) return "";
  const window = windowFor(key);
  const sort = effectiveSort(key);
  const { navigation, query } = usePageStore.getState();
  const parts = [
    window.offset,
    window.limit,
    navigation.sourceEndpoint,
    query.criteria,
    query.search,
    searchByFor(key) ?? "",
    sort?.key,
    sort?.dir,
    sort?.seed,
  ];
  if (key === "performers") {
    parts.push(
      query.performerSource,
      query.performerSort,
      query.performerSortDir,
      query.performerSeed
    );
  }
  return JSON.stringify(parts);
}

/**
 * The order a read of `key` uses, and the one its answer is keyed by.
 *
 * An overview module is a fixed window with no sort control: it reads in the
 * order its view opens with, not the one a list's toolbar left behind. The
 * read and its signature must agree, so both come through here.
 */
function effectiveSort(key: string): SortChoice | undefined {
  if (!PAGED_DATASETS.has(key)) return undefined;
  const { navigation, query } = usePageStore.getState();
  if (navigation.view === "overview") return defaultSortFor(key);
  return {
    key: query.sortKey,
    dir: query.sortDir,
    seed: query.sortSeed,
  };
}

/** The search field belongs to the search dataset only. */
function searchByFor(key: string): SearchBy | undefined {
  return key === "search" ? usePageStore.getState().query.searchBy : undefined;
}

/** Datasets whose stored rows can be the first paint. */
const QUICK_DATASETS = new Set(["subscribed", "newest", "trending", "cached"]);

/** The rows a dataset's result paints; an empty answer is not worth showing. */
function paintedRows(result: DatasetResult): unknown[] {
  if (Array.isArray(result.items)) return result.items;
  if (Array.isArray(result.performers)) return result.performers;
  return [];
}

/** The page machine reads; a result without a window is not exact. */
function feedPage(result: DatasetResult): FeedPage {
  const items = paintedRows(result);
  const count = toNum(
    (result as { count?: unknown; total?: unknown }).count ??
      (result as { total?: unknown }).total,
    items.length
  );
  const window = (result as { window?: PagedPage["window"] }).window ?? {
    matched: count,
    reach: count,
    whole: false,
    ended: false,
  };
  return {
    items,
    count,
    window,
    ended: (result as { ended?: unknown }).ended === true,
    refreshed: (result as { refreshed?: unknown }).refreshed === true,
    result,
  };
}

/** The read a machine asks for, built from the dataset's own window. */
function readOptions(
  key: string,
  page: number,
  options: { quick?: boolean; force?: boolean; reset?: boolean }
): DatasetOptions {
  const window = windowFor(key);
  const limit = window.limit;
  const sort = effectiveSort(key);
  return {
    force: options.force === true,
    quick: options.quick === true,
    // The manual refresh starts the source list over: stored pages and the
    // refresh clock go, and the answer is the head's.
    reset: options.reset === true,
    offset: limit === undefined ? undefined : Math.max(0, (page - 1) * limit),
    limit,
    // Every paged list is ordered by the store, in the page's sort.
    sort: sort?.key,
    direction: sort?.dir,
    seed: sort?.seed,
    q: usePageStore.getState().query.search || undefined,
    by: searchByFor(key),
  };
}

/** A failed refresh says why once per key per ten seconds, not once a poll. */
const failureToasts: Record<string, number> = {};
const FAILURE_TOAST_GAP_MS = 10_000;

function toastRefreshFailure(key: string, error: unknown): void {
  const now = Date.now();
  if (now - (failureToasts[key] ?? 0) < FAILURE_TOAST_GAP_MS) return;
  failureToasts[key] = now;
  toast(
    t("sdl.general.failed", {
      subject: t("sdl.general.refresh"),
      message: pluginErrorMessage(error),
    }),
    { variant: "danger" }
  );
}

function fail(key: string, failure: unknown): void {
  const hadRows = Boolean(usePageStore.getState().datasets[key]?.data);
  setPageDataset(key, {
    loading: false,
    refreshing: false,
    error: failure,
  });
  // The rows on screen survive a failed refresh: say why beside them instead
  // of replacing them with the error panel.
  if (hadRows) toastRefreshFailure(key, failure);
}

/**
 * One machine per dataset, created on first use.
 *
 * The host is the adapter: where the page number lives, how to read a page of
 * this dataset, and what to do with the answer. Everything else is shared.
 */
const lists = new Map<string, SceneListController<FeedPage>>();

function listFor(key: string): SceneListController<FeedPage> {
  const existing = lists.get(key);
  if (existing) return existing;
  const list = new SceneListController<FeedPage>({
    signature: () => signatureOf(key),
    page: () => windowFor(key).page,
    setPage: (page) => {
      // Only the list on screen owns the page number; an overview module or a
      // stored header reads the first window whatever page the feed is on.
      if (usePageStore.getState().navigation.view !== key) return;
      if (writePage) writePage(page);
      else setPageQuery({ page });
    },
    perPage: () => windowFor(key).limit ?? MAX_STREAM_PAGE_SIZE,
    read: (page, options) => {
      const load = DATASETS[key];
      if (!load) return Promise.reject(new Error("unknown dataset: " + key));
      return load(readOptions(key, page, options)).then(feedPage);
    },
    apply: (page, meta) => applyPage(key, page, meta),
    error: (failure) => fail(key, failure),
    onStatus: (status) => {
      setPageDataset(key, {
        loading: status.loading,
        refreshing: status.refreshing,
      });
    },
  });
  lists.set(key, list);
  return list;
}

function applyPage(key: string, page: FeedPage, meta: PagedApply): void {
  const result = page.result;
  // An empty quick answer is not worth painting — an empty list flashing
  // before the real one is worse than the spinner. The fresh read follows.
  if (meta.quick && paintedRows(result).length === 0) return;
  setPageDataset(key, {
    data: result,
    loading: false,
    // A quick paint keeps the shell in "refreshing" until the fresh read
    // lands; the fresh answer (or a silent entry refresh) ends it.
    refreshing: meta.quick && !meta.storedTurn,
    error: undefined,
  });
  if (key === "subscribed") {
    setPageBoxes(result.boxes || []);
  }
}

/** The view already has rows and the same question: refresh behind them. */
async function background(key: string): Promise<void> {
  setPageDataset(key, { error: undefined });
  await listFor(key).refreshQuiet(true);
}

/** Read in front of the reader: another question, or no rows yet. */
async function foreground(key: string, force = true): Promise<void> {
  setPageDataset(key, { error: undefined });
  await listFor(key).refreshForeground(force);
}

/**
 * Re-window a dataset's stored answer.
 *
 * A filter or a sort narrows what the source already answered, without
 * asking it again. A key with nothing stored has nothing to narrow, so it
 * reads fresh.
 */
export function rewindowDataset(
  key: string,
  force = usePageStore.getState().datasets[key]?.data === undefined
): Promise<void> {
  return foreground(key, force);
}

/** The first load: the store's rows, then the fresh read, in that order. */
async function coldPaint(key: string): Promise<void> {
  setPageDataset(key, {
    loading: true,
    refreshing: false,
    error: undefined,
  });
  await listFor(key).coldPaint(QUICK_DATASETS.has(key));
}

/**
 * Whether a dataset's source list is switched on.
 *
 * `viewDataKeys` already leaves a closed list out of a view's entry, but the
 * direct calls (a retry, a refresh sweep, a page turn) name a key themselves;
 * a closed list must answer none of them.
 */
function datasetEnabled(key: string): boolean {
  if (key === "newest") return sceneModeEnabled("newest");
  if (key === "trending") return sceneModeEnabled("trending");
  return true;
}

/** Whether the machine's last answer is still the question on screen. */
function sameQuestion(key: string): boolean {
  return lists.get(key)?.currentKey === signatureOf(key);
}

/**
 * One dataset read, as a promise.
 *
 * `ensureData` is the fire-and-forget loop the page uses; this is the same
 * read with its promise, for the callers that must hold still until the rows
 * are there (the scene dialog's page edges).
 *
 * A cold key paints its stored rows first and then reads fresh. With rows in
 * hand, a forced read goes in front (a filter or a sort changed the list) and
 * a background one keeps them.
 */
export function loadDataset(
  key: string,
  force?: boolean,
  keepRows = false
): Promise<void> {
  if (!DATASETS[key] || !datasetEnabled(key)) return Promise.resolve();
  if (!usePageStore.getState().datasets[key]?.data)
    return force ? foreground(key) : coldPaint(key);
  if (force) return keepRows ? background(key) : foreground(key);
  // Another window or filter reads the stored rows; only a submitted search
  // or an explicit refresh asks the source again.
  if (!sameQuestion(key)) return foreground(key, key !== "search");
  return Promise.resolve();
}

/** Move a list to another page; a click during a read is queued by the machine. */
export function turnDataset(key: string, page: number): Promise<void> {
  if (!datasetEnabled(key)) return Promise.resolve();
  return listFor(key)
    .turnTo(page)
    .then(() => undefined);
}

/** The list changed: page 1, its address, and a fresh read. */
export function restartDataset(key: string): Promise<void> {
  if (!datasetEnabled(key)) return Promise.resolve();
  return listFor(key)
    .restart({ force: key !== "search" })
    .then(() => undefined);
}

/**
 * The manual refresh of a source list: back to page 1 with the stream's
 * clock reset, so the head is read now and the answer is page 1's.
 */
export function refreshStreamDataset(key: string): Promise<boolean> {
  if (!DATASETS[key] || !datasetEnabled(key)) return Promise.resolve(false);
  return listFor(key).restart({ reset: true });
}

/** The sweep after `Sync`, and the loop behind `refreshDataset`. */
export function refreshDatasets(keys: string[]): void {
  for (const key of keys) {
    if (!DATASETS[key] || !datasetEnabled(key)) continue;
    if (usePageStore.getState().datasets[key]?.data) void background(key);
    else void foreground(key);
  }
}

/**
 * The retry beside a failed background refresh: the reader asked for a fresh
 * read.
 *
 * A manual refresh is also the one signal that the library may have moved —
 * a performer's stash ids are edited or imported in Stash, not through this
 * plugin — so it drops the session's local-link memo first. The read that
 * follows re-asks Stash once; every other reader shares that answer.
 */
export function refreshDataset(key: string): void {
  invalidateLocalMemos();
  refreshDatasets([key]);
}

/**
 * The subscription feed's own clock: run `Sync` when it is due.
 *
 * The page's background work on mount: the feed is the `Sync` task's, and the
 * page asks for it only when the due clock says one is owed. Returns true when
 * the task started, so the caller knows the rows it is about to draw are about
 * to be replaced. The ownership mirror is reconciled by the server on every
 * "missing" read, so there is nothing to trigger for it here.
 */
export async function syncIfDue(): Promise<boolean> {
  try {
    const status = await syncStatus();
    if (!status?.due) return false;
    const jobId = await runPluginTask("Sync");
    // The pass stamps the sync clock when it finishes, not when it starts:
    // the subscription note follows it in the background, without holding
    // this call (the page's own re-read runs either way).
    if (jobId) {
      void waitPluginTask(jobId)
        .then(() => refreshSyncClock())
        .catch(() => undefined);
    }
    return true;
  } catch {
    // No store or no task runner: the page still draws what it has.
    return false;
  }
}

let writePage: ((page: number) => void) | null = null;

/** Registered by the shell once it has built the chrome. */
export function setDataHandlers(handlers: {
  setPage?: (page: number) => void;
}): void {
  if (handlers.setPage) writePage = handlers.setPage;
}

/** The datasets a view draws from. */
export function viewDataKeys(view: string): string[] {
  switch (view) {
    case "overview":
      // Only the modules the reader kept: a section that is not on the page
      // must not cost a source request, nor fail loudly in the console.
      return overviewDataKeys(pluginSettingsSnapshot()?.overviewLayout);
    case "subscribed":
      return ["subscribed"];
    case "newest":
      // A list the reader switched off answers no read, even if some stale
      // view still names it.
      return sceneModeEnabled("newest") ? ["newest"] : [];
    case "trending":
      return sceneModeEnabled("trending") ? ["trending"] : [];
    case "cached":
      return ["cached"];
    // The search reads only after the reader submits a term, so opening the
    // mode (or switching back to it) must not ask the source anything.
    case "search":
      return [];
    // The local list is aggregated and paged by the store; the other modes
    // still derive from the subscribed scenes in the browser.
    case "performers":
      // Every performers list is aggregated and paged by the store.
      return ["performers"];
    case "performerFilter":
      // The performer page reads its own row and profile; a deep link no
      // longer needs the subscription feed to resolve who it names.
      return [];
    case "studioFilter":
    case "tagFilter":
      // The page resolves its source itself (`useEntityEndpoint`), so it does
      // not read the feed just to learn which source that is.
      return [];
    default:
      return [];
  }
}

export function ensureData(keys: string[], force?: boolean): void {
  for (const key of keys) {
    void (force ? loadDataset(key, true) : loadDataset(key));
  }
}

/**
 * Enter a view: load what it needs under one rule.
 *
 * A key without rows loads in front of the reader. A key with rows refreshes
 * behind them when the question (window, source, filters, order, search) is
 * the one it already answered, and reads in front when the question changed —
 * the old rows belong to a different list. The Overview modules and the feeds
 * both enter this way, so neither has a freshness rule of its own.
 */
export function enterDatasets(keys: string[]): void {
  for (const key of keys) {
    if (!DATASETS[key] || !datasetEnabled(key)) continue;
    if (!usePageStore.getState().datasets[key]?.data) {
      void coldPaint(key);
      continue;
    }
    if (!sameQuestion(key)) {
      // Another window is another list: the rows on hand are not this page's,
      // and showing them under the new number is what the shell avoids by
      // blanking. The Overview modules draw no loading row over data, so the
      // changed answer drops it too rather than flashing another list's rows.
      setPageDataset(key, { data: undefined });
      void foreground(key);
      continue;
    }
    void background(key);
  }
}
