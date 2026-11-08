/**
 * Multi-select on the Discover tab.
 *
 * This is the same interaction the discover page has (checkbox in the corner of
 * each card, select-all, ignore, import), but the tab is a native Stash grid
 * with a different style scope, so it keeps its own state and the checkbox
 * painting. The bar is a React component (`ui/selection-bar.tsx`) that reads
 * the store; the three actions that belong to other subsystems — re-rendering,
 * the import pipeline and the toast — are registered by `src/init.ts`.
 *
 * Decisions are one row each on the server (`stores/decisions`), shared by the
 * tab and the discover page.
 */
import { create } from "zustand";
import { type SceneItemLike, selectionKey } from "@/data/scenes";
import { t } from "@/lib/i18n";
import { clearKey, kindOf, set } from "@/stores/decisions";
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
  /** Repaint the tab (init: renderTabContent). */
  render(): void;
  /** Rescan the current entity (init: loadMissingScenes). */
  loadMissing(): void;
  /** The scene modal's notice strip (init: showModalNotice). */
  notice(text: string, kind: "error" | "warning" | "info"): void;
  /** The transient toast (init: toast). */
  toast(text: string, options?: ToastOptions): void;
}

export const useSelection = create<SelectionState>(() => ({
  on: false,
  keys: {},
  items: [],
  busy: false,
  prog: "",
}));

/** The state itself, for code that is not a component. */
export function getSelection(): SelectionState {
  return useSelection.getState();
}

let handlers: SelectionHandlers | null = null;

export function setSelectionHandlers(next: SelectionHandlers): void {
  handlers = next;
}

function selectionRender(): void {
  handlers?.render();
}

/** Clears the set when the tab switches entity: the old keys are meaningless. */
export function resetSelection(): void {
  useSelection.setState({
    on: false,
    keys: {},
    items: [],
    busy: false,
    prog: "",
  });
}

// ─── State ────────────────────────────────────────────────────────────────

export function selectionHas(item: SelectionItem): boolean {
  return !!useSelection.getState().keys[selectionKey(item)];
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
  const state = useSelection.getState();
  const count = state.items.length;
  const pageCount = selectionPageCount();
  return {
    count,
    pageCount,
    allOn: pageCount > 0 && count >= pageCount,
    busy: state.busy,
    progress: state.prog || "…",
  };
}

export function selectionProgress(text: string): void {
  useSelection.setState({ prog: text });
}

export function selectionToggle(item: SelectionItem | null | undefined): void {
  if (!item) return;
  const state = useSelection.getState();
  const key = selectionKey(item);
  if (state.keys[key]) {
    const keys = { ...state.keys };
    delete keys[key];
    useSelection.setState({
      keys,
      items: state.items.filter((entry) => selectionKey(entry) !== key),
    });
  } else {
    useSelection.setState({
      keys: { ...state.keys, [key]: 1 },
      items: [...state.items, item],
    });
  }
  // Native leaves selection mode when the last item is cleared.
  if (state.on && useSelection.getState().items.length === 0) {
    selectionExit();
  }
}

/** Toggles the current page as a unit; selections on other pages survive. */
export function selectionAll(): void {
  const page = pageItems();
  if (!page.length) return;
  const state = useSelection.getState();
  const allOn = page.every(selectionHas);
  const keep = state.items.filter((item) => !page.includes(item));
  const items = keep.slice();
  const keys: Record<string, number> = {};
  for (const item of keep) keys[selectionKey(item)] = 1;
  if (!allOn) {
    for (const item of page) {
      keys[selectionKey(item)] = 1;
      items.push(item);
    }
  }
  useSelection.setState({ items, keys });
  selectionRender();
}

export function selectionEnter(): void {
  const state = useSelection.getState();
  if (state.busy || state.on) return;
  useSelection.setState({ on: true, keys: {}, items: [], prog: "" });
  bindSelectionEscape();
  selectionRender();
}

let escapeBound = false;

/** Esc exits, unless the scene modal is open — one Esc must not close both. */
function bindSelectionEscape(): void {
  if (escapeBound) return;
  escapeBound = true;
  document.addEventListener("keydown", (event) => {
    const state = useSelection.getState();
    if (event.key !== "Escape" || !state.on || state.busy) {
      return;
    }
    if (document.querySelector(".sdr-scene-modal")) return;
    selectionExit();
  });
}

export function selectionExit(): void {
  const state = useSelection.getState();
  if (!state.on || state.busy) return;
  useSelection.setState({ on: false, keys: {}, items: [], prog: "" });
  selectionRender();
}

// ─── Batch actions ────────────────────────────────────────────────────────

/**
 * Batch ignore writes one decision per scene and leaves the items in
 * `cachedMissing`: hiding them is the filter's job (`getFilteredMissing`). If
 * they were dropped here, "show ignored" could never bring them back while
 * the decision still existed — two lists that disagree.
 */
export async function selectionIgnore(): Promise<void> {
  const state = useSelection.getState();
  if (state.busy) return;
  const items = state.items.slice();
  if (!items.length) return;
  const keys: string[] = [];
  let failed = 0;
  let already = 0;

  for (const item of items) {
    // Skip anything already ignored: re-ignoring is idempotent, but undo would
    // then remove the *older* decision along with this one.
    if (isIgnored(item)) {
      already++;
      continue;
    }
    const endpoint = String(item.endpoint ?? item.box?.endpoint ?? "");
    const sceneId = String(item.scene?.id ?? "");
    if (!endpoint || !sceneId) {
      failed++;
      continue;
    }
    const result = await set("ignored", endpoint, sceneId);
    if (result.ok) keys.push(result.key);
    else failed++;
  }

  useSelection.setState({ on: false, keys: {}, items: [] });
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
  handlers?.toast(message, {
    actionText: t("tab.select.undo"),
    duration: 6000,
    onAction: () => {
      void Promise.all(keys.map((key) => clearKey("ignored", key))).then(() => {
        // Rescan instead of just clearing the list: the decisions are gone, so
        // the scenes come back, and only a real read can restore the count.
        handlers?.loadMissing();
      });
    },
  });
}

function isIgnored(item: SelectionItem): boolean {
  const endpoint = item.endpoint ?? item.box?.endpoint;
  return (
    kindOf(String(endpoint ?? ""), String(item.scene?.id ?? "")) === "ignored"
  );
}

// ─── DOM ──────────────────────────────────────────────────────────────────
