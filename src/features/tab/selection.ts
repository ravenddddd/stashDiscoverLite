/**
 * Multi-select on the Discover tab.
 *
 * This is the same interaction the discover page has (checkbox in the corner of
 * each card, select-all, ignore, import), but the tab is a native Stash grid
 * with a different style scope, so it keeps its own state and the checkbox
 * painting. The bar is a React component (`ui/selection-bar.tsx`) that
 * subscribes to the revision published here. The three actions that belong to
 * other subsystems — re-rendering, the import pipeline and the toast — are
 * registered by `main.ts`, the same way `state/tab-cards.ts` receives its
 * handlers.
 *
 * Decisions still go through `dpIgnore`, so the tab and the discover page share
 * one ignore store.
 */
import { type SceneItemLike, selectionKey } from "@/data/scenes";
import { t } from "@/lib/i18n";
import { dpIgnore } from "@/stores/ignore";
import { getTabView } from "./state/tab-view";

export interface SelectionItem extends SceneItemLike {
  images?: unknown;
}

export interface SelectionState {
  on: boolean;
  keys: Record<string, number>;
  items: SelectionItem[];
  busy: boolean;
  prog: string;
}

export interface ToastOptions {
  html?: string;
  title?: string;
  duration?: number;
  actionText?: string;
  onAction?: () => void;
}

export interface SelectionHandlers {
  /** Repaint the tab (main.ts: renderTabContent). */
  render(): void;
  /** Rescan the current entity (main.ts: loadMissingScenes). */
  loadMissing(): void;
  /** The scene modal's notice strip (main.ts: showModalNotice). */
  notice(text: string, kind: "error" | "warning" | "info"): void;
  /** The transient toast (main.ts: dpToast). */
  toast(text: string, options?: ToastOptions): void;
}

export const selectionState: SelectionState = {
  on: false,
  keys: {},
  items: [],
  busy: false,
  prog: "",
};

let handlers: SelectionHandlers | null = null;

export function setSelectionHandlers(next: SelectionHandlers): void {
  handlers = next;
}

function selectionRender(): void {
  handlers?.render();
}

// The selection bar is React-owned; it subscribes to this revision. Paging
// changes the page count without changing the selection, which is why the bar
// also subscribes to `tab-cards`.
let revision = 0;
const subscribers = new Set<() => void>();

export function subscribeSelection(listener: () => void): () => void {
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}

export function getSelectionRevision(): number {
  return revision;
}

function selectionChanged(): void {
  revision++;
  for (const listener of subscribers) listener();
}

/** Clears the set when the tab switches entity: the old keys are meaningless. */
export function resetSelection(): void {
  selectionState.on = false;
  selectionState.keys = {};
  selectionState.items = [];
  selectionState.busy = false;
  selectionState.prog = "";
  selectionChanged();
}

// ─── State ────────────────────────────────────────────────────────────────

export function selectionHas(item: SelectionItem): boolean {
  return !!selectionState.keys[selectionKey(item)];
}

/** The items the current page shows. */
function pageItems(): SelectionItem[] {
  return getTabView().cards.cards.map((card) => card.item as SelectionItem);
}

export function selectionPageCount(): number {
  const cards = getTabView().cards;
  return cards.visible ? cards.cards.length : 0;
}

export interface SelectionBarModel {
  count: number;
  pageCount: number;
  allOn: boolean;
  busy: boolean;
  progress: string;
}

/** Everything the bar renders; pure so it can be tested without React. */
export function selectionBarModel(): SelectionBarModel {
  const count = selectionState.items.length;
  const pageCount = selectionPageCount();
  return {
    count,
    pageCount,
    allOn: pageCount > 0 && count >= pageCount,
    busy: selectionState.busy,
    progress: selectionState.prog || "…",
  };
}

export function selectionProgress(text: string): void {
  selectionState.prog = text;
  selectionChanged();
}

export function selectionToggle(item: SelectionItem | null | undefined): void {
  if (!item) return;
  const key = selectionKey(item);
  if (selectionState.keys[key]) {
    delete selectionState.keys[key];
    selectionState.items = selectionState.items.filter(
      (entry) => selectionKey(entry) !== key
    );
  } else {
    selectionState.keys[key] = 1;
    selectionState.items.push(item);
  }
  // Native leaves selection mode when the last item is cleared.
  if (selectionState.on && selectionState.items.length === 0) {
    selectionExit();
    return;
  }
  // The card's own `selected` prop repaints with the next view publish; the
  // bar listens to the revision.
  selectionChanged();
}

/** Toggles the current page as a unit; selections on other pages survive. */
export function selectionAll(): void {
  const page = pageItems();
  if (!page.length) return;
  const allOn = page.every(selectionHas);
  const keep = selectionState.items.filter((item) => !page.includes(item));
  selectionState.items = keep.slice();
  selectionState.keys = {};
  for (const item of keep) selectionState.keys[selectionKey(item)] = 1;
  if (!allOn) {
    for (const item of page) {
      selectionState.keys[selectionKey(item)] = 1;
      selectionState.items.push(item);
    }
  }
  selectionRender();
  selectionChanged();
}

export function selectionEnter(): void {
  if (selectionState.busy || selectionState.on) return;
  selectionState.on = true;
  selectionState.keys = {};
  selectionState.items = [];
  selectionState.prog = "";
  bindSelectionEscape();
  selectionRender();
  selectionChanged();
}

let escapeBound = false;

/** Esc exits, unless the scene modal is open — one Esc must not close both. */
function bindSelectionEscape(): void {
  if (escapeBound) return;
  escapeBound = true;
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !selectionState.on || selectionState.busy) {
      return;
    }
    if (document.querySelector(".sdr-scene-modal")) return;
    selectionExit();
  });
}

export function selectionExit(): void {
  if (!selectionState.on || selectionState.busy) return;
  selectionState.on = false;
  selectionState.keys = {};
  selectionState.items = [];
  selectionState.prog = "";
  selectionRender();
  selectionChanged();
}

// ─── Batch actions ────────────────────────────────────────────────────────

/**
 * Batch ignore writes only the ignore record and deliberately leaves the item
 * in `cachedMissing`: hiding it is the filter's job (`getFilteredMissing`). If
 * the item were dropped here, "show ignored" could never bring it back while
 * the record still existed — two lists that disagree.
 */
export function selectionIgnore(): void {
  if (selectionState.busy) return;
  const items = selectionState.items.slice();
  if (!items.length) return;
  const keys: string[] = [];
  let dropped = 0;
  let failed = 0;
  let already = 0;

  for (const item of items) {
    // Skip anything already ignored: re-ignoring is idempotent, but undo would
    // then remove the *older* decision along with this one.
    if (isIgnored(item)) {
      already++;
      continue;
    }
    const result = dpIgnore.ignoreScene(
      item as unknown as Parameters<typeof dpIgnore.ignoreScene>[0]
    );
    if (result.ok) {
      if (result.key) keys.push(result.key);
      dropped += result.dropped || 0;
    } else {
      failed++;
    }
  }

  selectionState.on = false;
  selectionState.keys = {};
  selectionState.items = [];
  selectionRender();

  if (!keys.length) {
    if (already) {
      handlers?.toast(t("tab.select.alreadyIgnored", { count: already }), {
        duration: 4000,
      });
      return;
    }
    handlers?.notice(t("tab.select.ignoreFailed"), "error");
    return;
  }

  let message = t("tab.select.ignored", { count: keys.length });
  if (failed) message += t("tab.select.failed", { count: failed });
  if (already) message += t("tab.select.skipped", { count: already });
  if (dropped) message += t("tab.select.dropped", { count: dropped });
  handlers?.toast(message, {
    actionText: t("tab.select.undo"),
    duration: 6000,
    onAction: () => {
      for (const key of keys) dpIgnore.remove("scenes", key);
      // Rescan instead of just clearing the list: the records are gone, so the
      // scenes come back, and only a real scan can restore the count.
      handlers?.loadMissing();
    },
  });
}

function isIgnored(item: SelectionItem): boolean {
  const endpoint = item.endpoint ?? item.box?.endpoint;
  return dpIgnore.isSceneIgnored(
    String(endpoint ?? ""),
    String(item.scene?.id ?? "")
  );
}

// ─── DOM ──────────────────────────────────────────────────────────────────
