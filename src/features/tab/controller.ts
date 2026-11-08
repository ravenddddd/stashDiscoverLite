/**
 * The tab's controller: load, paging, and the small view actions.
 *
 * The tab is one source's view of one entity. Opening it reads two counts
 * (what the source lists, what the library already owns) and one page; deeper
 * pages are fetched on demand and stored, so paging back is local.
 */
import { type StashBox, getStashBoxes } from "@/config/boxes";
import { type PluginSettings, getPluginSettings } from "@/config/settings";
import { t } from "@/lib/i18n";
import { runPluginTask, scanScope } from "@/api/catalog";
import { countOwnedOnSource } from "@/data/local-owned";
import { toast } from "@/ui/toast";
import { useSelection } from "@/features/tab/selection";
import { sessionState as _state } from "@/features/tab/state/session";
import {
  discoverPageUrl,
  discoverPathBase,
  replaceUrlSilently,
} from "@/features/tab/route";
import {
  type LocalEntity,
  LOCAL_LOADERS,
  loadLocalPerformer,
} from "./data/local";
import { requestTabRepaint } from "./data/runtime";
import {
  knownPageCount,
  loadTabAll,
  loadTabPage,
  missingPageCount,
  sortCachedMissing,
} from "./data/sources";

/** Reads what the catalog has for the current entity, one page at a time. */
export async function loadMissingScenes(): Promise<void> {
  const performerId = _state.performerId;
  if (!performerId) return;

  _state.loadInitiated = true;
  _state.loadError = "";
  _state.currentPage = 1;
  _state.cachedMissing = [];
  _state.showIgnored = false;
  _state.searchQuery = "";
  _state.tabTotal = 0;
  _state.tabOwned = 0;
  _state.tabComplete = false;
  _state.tabStored = 0;
  _state.pageLoading = false;
  // The pane shows Stash's loading panel until this read answers (or fails).
  _state.viewState = "loading";

  // Switching entity invalidates the selection: the keys no longer match.
  useSelection.setState({ on: false, keys: {}, items: [], prog: "" });
  requestTabRepaint();

  try {
    const [performer, boxes, settings] = await Promise.all([
      (LOCAL_LOADERS[_state.entityType] ?? loadLocalPerformer)(performerId),
      getStashBoxes(),
      getPluginSettings(),
    ]);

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
    selectQueryBoxes(boxes, settings, stashIdMap);
    const box = _state.queryBoxes[0];
    const stashId = box ? _state.boxStashIds[box.endpoint] : "";
    if (!box || !stashId) {
      _state.viewState = "no-ids";
      requestTabRepaint();
      return;
    }

    // "Missing" is reconciled by the catalogue read itself (the server reads
    // Stash's own links before selecting rows), so the page needs no extra
    // round trip here.

    // The two counts: the source's list, and the library's half. The local
    // count is a Stash query; the source's count came with the stream read.
    const [owned] = await Promise.all([
      countOwnedOnSource({
        entityType: _state.entityType,
        localId: performerId,
        endpoint: box.endpoint,
      }).catch(() => 0),
      loadTabPage(1),
    ]);
    _state.tabOwned = owned;

    _state.viewState =
      _state.tabTotal === 0 && _state.cachedMissing.length === 0
        ? "empty"
        : "content";
    requestTabRepaint();
    // An address that named a page (`&p=5`) gets it now that the first read
    // has said how much of the list is stored.
    await applyPendingPage();
  } catch (error) {
    console.error("[SDR] catalog read failed:", error);
    _state.loadError = (error as Error | null)?.message ?? String(error);
    _state.viewState = "fatal";
    requestTabRepaint();
  }
}

function applyEntity(performer: LocalEntity): Record<string, string> {
  const stashIdMap: Record<string, string> = {};
  for (const link of performer.stash_ids ?? []) {
    if (link.endpoint && link.stash_id) {
      stashIdMap[link.endpoint.toLowerCase()] = String(link.stash_id);
    }
  }
  return stashIdMap;
}

function selectQueryBoxes(
  boxes: StashBox[],
  settings: PluginSettings,
  stashIdMap: Record<string, string>
): void {
  const preferred = stringSetting(settings, "preferredBox")
    .trim()
    .toLowerCase();

  let queryBoxes = boxes.filter((box) => {
    const endpoint = box.endpoint.toLowerCase();
    if (!stashIdMap[endpoint]) return false;
    if (preferred && !endpoint.includes(preferred)) return false;
    return true;
  });

  if (queryBoxes.length === 0 && preferred) {
    queryBoxes = boxes.filter(
      (box) => !!stashIdMap[box.endpoint.toLowerCase()]
    );
  }

  // One source per tab (v20: a row belongs to one source). The first match is
  // the preferred one, or the first configured source carrying this entity.
  _state.queryBoxes = queryBoxes.slice(0, 1);
  const boxStashIds: Record<string, string> = {};
  for (const box of _state.queryBoxes) {
    boxStashIds[box.endpoint] = stashIdMap[box.endpoint.toLowerCase()] ?? "";
  }
  _state.boxStashIds = boxStashIds;
}

function stringSetting(settings: PluginSettings, key: string): string {
  const value = settings[key];
  return typeof value === "string" ? value : "";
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
  if (_state.tabComplete) {
    // The whole list is already in memory; the page slice is local.
    return;
  }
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
  replaceUrlSilently(discoverPageUrl(base, _state.currentPage));
}

/** The page the reader asked for while another was still being read. */
let pendingPage: number | null = null;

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
    console.error("[SDR] page read failed:", error);
    _state.loadError = (error as Error | null)?.message ?? String(error);
  } finally {
    _state.pageLoading = false;
  }
  const next = pendingPage;
  pendingPage = null;
  // The read may have finished the stream (its last page came back short):
  // the tab is local now, and a stream read would put one page back over the
  // whole list it just read. The page the reader asked for is a slice of that
  // list; the repaint below draws it from there.
  if (next !== null && next !== page && !_state.tabComplete) {
    await queuePageRead(next);
    return;
  }
  requestTabRepaint();
}

/** Kept for callers that used to request more data; now just repaints. */
export function loadAndRender(): void {
  if (_state.currentPage > missingPageCount()) {
    _state.currentPage = missingPageCount();
  }
  requestTabRepaint();
}

/** Change the page size, returning to the first page. */
export async function changePerPage(newPerPage: number): Promise<void> {
  _state.perPage = newPerPage;
  _state.currentPage = 1;
  syncPageUrl();
  if (!_state.tabComplete) {
    await queuePageRead(1);
  }
  requestTabRepaint();
}

/**
 * The toolbar toggle: hide scenes that are not released yet (the default) or
 * include them. The read itself carries the filter, so both the paged and the
 * fully-stored modes have to be asked again.
 */
export async function setReleasedOnly(value: boolean): Promise<void> {
  if (_state.releasedOnly === value) return;
  _state.releasedOnly = value;
  _state.currentPage = 1;
  syncPageUrl();
  requestTabRepaint();
  try {
    if (_state.tabComplete) await loadTabAll();
    else await queuePageRead(1);
  } catch (error) {
    console.error("[SDR] released-only toggle failed:", error);
    _state.loadError = (error as Error | null)?.message ?? String(error);
  }
  requestTabRepaint();
}

/**
 * Re-sort. Only unlocked once the whole list is stored: sorting one page of a
 * date-ordered list is not sorting the list (doc/architecture.md §9.2).
 */
export async function changeSort(dir: "ASC" | "DESC"): Promise<void> {
  if (!_state.tabComplete) return;
  if (_state.sortDir === dir) return;
  _state.sortDir = dir;
  sortCachedMissing();
  _state.currentPage = 1;
  syncPageUrl();
  requestTabRepaint();
}

/** The toolbar's "scan the whole filmography" action. */
export function canFilterOrSort(): boolean {
  return _state.tabComplete;
}

/**
 * Ask Stash to run `Scan` for this entity. The task stores the whole
 * filmography; the tab unlocks search and sort once it has finished.
 */
export async function scanEntity(): Promise<void> {
  const box = _state.queryBoxes[0];
  const stashId = box ? _state.boxStashIds[box.endpoint] : "";
  if (!box || !stashId) return;
  try {
    await runPluginTask("Scan", {
      scope: scanScope(box.endpoint, _state.entityType, stashId),
    });
    toast(t("tab.scan.started"), { duration: 4000 });
  } catch (error) {
    toast(String((error as Error)?.message ?? error), { duration: 6000 });
  }
}

/** True once the stored pages cover the whole list. */
export function isComplete(): boolean {
  return _state.tabComplete;
}

// ─── View actions ─────────────────────────────────────────────────────────

/**
 * Temporarily show ignored scenes. This is a viewing aid: it re-reads with
 * `include_ignored`, because the catalog filters them out by default.
 */
export async function setIgnoredShown(on: boolean): Promise<void> {
  _state.showIgnored = !!on;
  _state.currentPage = 1;
  requestTabRepaint();
  await reload();
}

/** Re-read the catalog (the notice strip's retry, a refresh). */
export async function retryLoad(): Promise<void> {
  await loadMissingScenes();
}

async function reload(): Promise<void> {
  if (_state.tabComplete && _state.searchQuery) {
    await loadTabAll();
    return;
  }
  await loadTabPage(_state.currentPage);
}

/** Commit a toolbar search and return to the first page. */
export function setSearchQuery(query: string): void {
  _state.searchQuery = query;
  _state.currentPage = 1;
  requestTabRepaint();
}

/** Card size is a reading preference; it never re-queries. */
export function setZoom(zoom: number): void {
  _state.zoom = zoom;
  requestTabRepaint();
}
