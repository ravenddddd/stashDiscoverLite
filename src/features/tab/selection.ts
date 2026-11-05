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
import { callGQL } from "@/api/stash";
import { type SceneItemLike, selectionKey } from "@/data/scenes";
import { t } from "@/lib/i18n";
import { dpIgnore } from "@/stores/ignore";
import { sessionState } from "./state/session";
import { getTabCards } from "./state/tab-cards";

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
  /** Turn one item into an import draft (main.ts: planSceneImport). */
  planImport(item: SelectionItem, scene: unknown): Promise<unknown>;
  /** Submit that draft (main.ts: submitSceneImport). */
  submitImport(draft: unknown, pick: unknown): Promise<unknown>;
  /** Field defaults shared with the discover page (main.ts: pickFromPrefs). */
  pickPrefs(draft: unknown): unknown;
  /** The coloured success/skip/fail summary (main.ts: importSummaryHtml). */
  importSummary(ok: number, skip: number, failed: number): string;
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

// ─── Icons ────────────────────────────────────────────────────────────────
// Shared 24-unit viewBox and 15px display size, so × and select-all read as
// equal weights (the old text `&times;` could not fill the box).
const ICON_CHECK =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>';

// ─── State ────────────────────────────────────────────────────────────────

export function selectionHas(item: SelectionItem): boolean {
  return !!selectionState.keys[selectionKey(item)];
}

/** The items on the current page, read back from the DOM (`__sdrItem`). */
export function selectionPageItems(): SelectionItem[] {
  const pane = document.querySelector(".sdr-tab-pane");
  const items: SelectionItem[] = [];
  if (!pane) return items;
  pane
    .querySelectorAll<HTMLElement>(".sdr-scene-card, .sdr-scene-table tbody tr")
    .forEach((node) => {
      const item = (node as HTMLElement & { __sdrItem?: SelectionItem })
        .__sdrItem;
      if (item) items.push(item);
    });
  return items;
}

/** The items the current page shows, from the card store or the DOM table. */
export function selectionPageCount(): number {
  const cards = getTabCards();
  if (cards.visible) return cards.cards.length;
  return selectionPageItems().length;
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

/**
 * Marks classes in place instead of re-rendering: one checkbox click would
 * otherwise rebuild forty cards and jump the scroll position.
 */
export function selectionPaint(): void {
  const pane = document.querySelector(".sdr-tab-pane");
  if (!pane) return;
  pane
    .querySelectorAll<HTMLElement>(".sdr-scene-card, .sdr-scene-table tbody tr")
    .forEach((host) => {
      const item = (host as HTMLElement & { __sdrItem?: SelectionItem })
        .__sdrItem;
      if (!item) return;
      const on = selectionHas(item);
      host.classList.toggle("is-sel", on);
      // React cards draw their own native checkbox; the legacy selbox is only
      // for the DOM table.
      let box = host.querySelector<HTMLElement>(".sdr-dp-selbox");
      if (!box && host.tagName === "TR") {
        box = document.createElement("span");
        box.className = "sdr-dp-selbox";
        // List mode hangs it in the cover cell (the row itself has no anchor).
        const cell = host.querySelector("td");
        if (cell) cell.appendChild(box);
      }
      if (box) box.innerHTML = on ? ICON_CHECK : "";
    });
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
  selectionPaint();
  selectionChanged();
}

/** Toggles the current page as a unit; selections on other pages survive. */
export function selectionAll(): void {
  const page = selectionPageItems();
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
  selectionPaint();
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
    if (document.querySelector(".sdr-modal")) return;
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

/** Batch import, serial with a 150ms gap, using the discover page's defaults. */
export function selectionImport(): void {
  if (selectionState.busy) return;
  const items = selectionState.items.slice();
  if (!items.length) return;
  selectionState.busy = true;
  selectionProgress(t("tab.select.preparing"));

  const total = items.length;
  let at = 0;
  let ok = 0;
  let skip = 0;
  let lastError = "";
  const failed: SelectionItem[] = [];
  const ownedCodes: Record<string, number> = {};

  callGQL("query{findScenes(filter:{per_page:-1}){scenes{code}}}")
    .then((data) => {
      const scenes =
        (
          data as
            | { findScenes?: { scenes?: Array<{ code?: string | null }> } }
            | null
            | undefined
        )?.findScenes?.scenes ?? [];
      for (const scene of scenes) {
        if (scene.code) ownedCodes[scene.code.trim().toLowerCase()] = 1;
      }
    })
    .catch(() => {
      // A failed preflight only means no code-dedupe; the import still runs.
    })
    .then(next);

  function next(): void {
    if (at >= total) {
      finish();
      return;
    }
    const item = items[at++] as SelectionItem;
    const scene = (item.scene ?? {}) as {
      id?: string | number | null;
      code?: string | null;
    };
    selectionProgress(t("tab.select.importing", { at, total }));
    const code = scene.code ? String(scene.code).trim().toLowerCase() : "";
    if (code && ownedCodes[code]) {
      skip++;
      tick();
      return;
    }
    const planImport = handlers?.planImport;
    const submitImport = handlers?.submitImport;
    if (!planImport || !submitImport || !handlers) {
      finish();
      return;
    }
    planImport(item, scene)
      .then((draft) => submitImport(draft, handlers?.pickPrefs(draft)))
      .then(() => {
        ok++;
        const cached = sessionState.cachedMissing as unknown as SelectionItem[];
        const index = cached.indexOf(item);
        if (index !== -1) sessionState.cachedMissing.splice(index, 1);
        tick();
      })
      .catch((error: unknown) => {
        lastError = error instanceof Error ? error.message : String(error);
        console.warn("[SDR] tab batch import failed:", scene.id, error);
        failed.push(item);
        tick();
      });
  }

  function tick(): void {
    setTimeout(next, 150);
  }

  function finish(): void {
    selectionState.busy = false;
    selectionState.prog = "";
    // Failures stay selected so the user can retry in place.
    selectionState.on = failed.length > 0;
    selectionState.items = failed.slice();
    selectionState.keys = {};
    for (const item of failed) selectionState.keys[selectionKey(item)] = 1;
    selectionRender();
    selectionChanged();
    const current = handlers;
    current?.toast("", {
      html: current.importSummary(ok, skip, failed.length),
      title: failed.length && lastError ? lastError : "",
      duration: 6000,
    });
  }
}

// ─── DOM ──────────────────────────────────────────────────────────────────

/**
 * Card/row → item. Captured before the card's own click handler runs, so the
 * modal does not also open; `stopPropagation` ends the bubbled open.
 */
export function bindSelection(host: HTMLElement): void {
  host.addEventListener(
    "click",
    (event) => {
      if (!selectionState.on) return;
      const target = event.target as HTMLElement | null;
      if (!target?.closest) return;
      const node = (target.closest(".sdr-scene-card") ??
        target.closest(".sdr-scene-table tbody tr")) as
        | (HTMLElement & { __sdrItem?: SelectionItem })
        | null;
      if (!node?.__sdrItem) return;
      event.preventDefault();
      event.stopPropagation();
      selectionToggle(node.__sdrItem);
    },
    true
  );
}
