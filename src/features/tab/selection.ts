/**
 * Multi-select on the Discover tab.
 *
 * This is the same interaction the discover page has (checkbox in the corner of
 * each card, select-all, ignore, import), but the tab is a native Stash grid
 * with a different style scope, so it keeps its own state and DOM. The state
 * object, the checkbox painting and the selection bar all live here; the three
 * actions that belong to other subsystems — re-rendering, the import pipeline
 * and the toast — are registered by `main.ts`, the same way
 * `state/tab-cards.ts` receives its handlers.
 *
 * Decisions still go through `dpIgnore`, so the tab and the discover page share
 * one ignore store.
 */
import { callGQL } from "../../api/stash";
import { type SceneItemLike, selectionKey } from "../../data/scenes";
import { t } from "../../lib/i18n";
import { dpIgnore } from "../../stores/ignore";
import { sessionState } from "./state/session";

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

/** Clears the set when the tab switches entity: the old keys are meaningless. */
export function resetSelection(): void {
  selectionState.on = false;
  selectionState.keys = {};
  selectionState.items = [];
  selectionState.busy = false;
  selectionState.prog = "";
}

// ─── Icons ────────────────────────────────────────────────────────────────
// Shared 24-unit viewBox and 15px display size, so × and select-all read as
// equal weights (the old text `&times;` could not fill the box).
const ICON_CHECK =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>';

// Two states for the checkbox: an empty box, or a box with a check once the
// page is fully selected. The entry point does not use a checkbox — that would
// read "entering selection" as "everything is already selected".
const ICON_BOX =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<rect x="3" y="3" width="18" height="18" rx="3.5"/></svg>';
const ICON_BOX_ON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<rect x="3" y="3" width="18" height="18" rx="3.5"/><path d="M7.5 12.3l3.2 3.2 5.8-6.4"/></svg>';
const ICON_X =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" aria-hidden="true"><path d="M4.5 4.5l15 15M19.5 4.5l-15 15"/></svg>';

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

export function selectionCount(): void {
  const count = selectionState.items.length;
  const pageCount = selectionPageItems().length;
  const pane = document.querySelector(".sdr-tab-pane");
  const label = pane?.querySelector<HTMLElement>(".sdr-tabsel-count");
  if (label) {
    // Native select shows just a number; no "N selected · M on page" prose.
    label.textContent = selectionState.busy
      ? selectionState.prog || "…"
      : String(count);
    label.title = t("tab.select.count", { count, pageCount });
  }
  const ignore = pane?.querySelector<HTMLButtonElement>(".sdr-tabsel-ignore");
  const importButton =
    pane?.querySelector<HTMLButtonElement>(".sdr-tabsel-import");
  if (ignore) ignore.disabled = !count || selectionState.busy;
  if (importButton) importButton.disabled = !count || selectionState.busy;

  const all = pane?.querySelector<HTMLElement>(".sdr-tabsel-all");
  if (all) {
    const allOn = pageCount > 0 && count >= pageCount;
    all.classList.toggle("on", allOn);
    // The icon is the state: a checked box after select-all, an empty one otherwise.
    all.innerHTML = allOn ? ICON_BOX_ON : ICON_BOX;
    all.title = allOn
      ? t("tab.select.page.deselect")
      : t("tab.select.page.select");
  }
}

export function selectionProgress(text: string): void {
  selectionState.prog = text;
  selectionCount();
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
  selectionCount();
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
}

export function selectionEnter(): void {
  if (selectionState.busy || selectionState.on) return;
  selectionState.on = true;
  selectionState.keys = {};
  selectionState.items = [];
  selectionState.prog = "";
  bindSelectionEscape();
  selectionRender();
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
 * The action group that joins the native filter toolbar. Every button uses the
 * native `.btn` classes, so height, radius and hover match Stash's own toolbar
 * instead of inventing another dark capsule.
 */
export function buildSelectionBar(): HTMLElement {
  const bar = document.createElement("div");
  bar.className = "sdr-tabsel";

  // Exit / count / select-all form one control: only inside `.btn-group` does
  // bootstrap collapse the borders into a single outer frame.
  const core = document.createElement("div");
  core.className = "btn-group";
  core.setAttribute("role", "group");

  const exit = document.createElement("button");
  exit.type = "button";
  exit.className = "btn btn-secondary sdr-tabsel-x";
  exit.innerHTML = ICON_X;
  exit.title = t("tab.select.exit");
  exit.onclick = selectionExit;
  core.appendChild(exit);

  const count = document.createElement("span");
  count.className = "btn btn-secondary sdr-tabsel-count";
  count.setAttribute("aria-live", "polite");
  core.appendChild(count);

  const all = document.createElement("button");
  all.type = "button";
  all.className = "btn btn-secondary sdr-tabsel-all";
  all.innerHTML = ICON_BOX;
  all.title = t("tab.select.page.select");
  all.onclick = selectionAll;
  core.appendChild(all);

  bar.appendChild(core);

  const ignore = document.createElement("button");
  ignore.type = "button";
  ignore.className = "btn btn-secondary sdr-tabsel-ignore";
  ignore.textContent = t("tab.select.ignore");
  ignore.onclick = selectionIgnore;
  bar.appendChild(ignore);

  const importButton = document.createElement("button");
  importButton.type = "button";
  importButton.className = "btn btn-primary sdr-tabsel-import";
  importButton.textContent = t("tab.select.add");
  importButton.onclick = selectionImport;
  bar.appendChild(importButton);

  return bar;
}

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
