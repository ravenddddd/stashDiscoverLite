/**
 * Selection mode (§8 / §13.3): the filter row turns into a selection bar in
 * place, and the cards and table rows of the current page grow a tick box.
 *
 * The shape follows Stash's own selection — no extra floating bar. Once
 * selection starts only the current page can be picked: search, sort, source,
 * page size and paging are all hidden, because each of them changes which
 * items the page holds, and a kept selection would no longer line up with what
 * is on screen.
 *
 * There is one selection set, not one per kind: the overview shows scenes and
 * performers together (2026-10-29). A scene item is the stash-box item as it
 * arrives (`.scene.id`); a performer is wrapped as
 * `{__kind: "performer", endpoint, performer: {stashId, name, image}}`. The
 * `s:` / `p:` prefixes keep the two apart, and the same performer appearing in
 * several modules counts once.
 */
import { t } from "@/lib/i18n";
import {
  ignorePerformer,
  ignoreSceneItem,
  ignoreStore,
  isPerformerIgnored,
  isSceneIgnored,
  removeIgnore,
  toast,
} from "./bridge";
import { emitUnread, followHas, followToggle } from "./stores";
import { pageState } from "./state";
import { el, icons as I } from "./ui/dom";

export interface SelectablePerformer {
  stashId?: string;
  name?: string;
  image?: string;
  aliases?: string[];
  country?: string;
  birthdate?: string;
  gender?: string;
  localId?: string | null;
}

/** A discover item the selection set can hold. */
export interface SelectableItem {
  endpoint?: string;
  /** "performer" for the wrapped per-performer items; scenes have no kind. */
  __kind?: string;
  scene?: { id?: string | number; [key: string]: unknown } | null;
  performer?: SelectablePerformer;
  [key: string]: unknown;
}

/** The element a card/row/mini-card hangs its item on. */
type ItemNode = HTMLElement & { __sdrItem?: SelectableItem };

interface SelectionState {
  on: boolean;
  keys: Record<string, number>;
  items: SelectableItem[];
  busy: boolean;
}

let progress = "";

function selection(): SelectionState {
  return pageState.sel as unknown as SelectionState;
}

/**
 * The page shell owns the toolbar and the tabs; this module asks it to repaint
 * them. Registered once at startup, so `enterSel`/`exitSel` do not need to
 * import the shell (which imports them).
 */
let chromeSync: () => void = () => undefined;

export function setChromeSync(handler: () => void): void {
  chromeSync = handler;
}

export function selKey(item: SelectableItem | null | undefined): string {
  const endpoint = String(item?.endpoint || "").toLowerCase();
  if (item?.__kind === "performer") {
    return `p:${endpoint}:${String(item.performer?.stashId || "").toLowerCase()}`;
  }
  return `s:${endpoint}:${String(item?.scene?.id || "").toLowerCase()}`;
}

export function selKind(
  item: SelectableItem | null | undefined
): "performer" | "scene" {
  return item?.__kind === "performer" ? "performer" : "scene";
}

export function selHas(item: SelectableItem | null | undefined): boolean {
  return !!selection().keys[selKey(item)];
}

export function selToggle(item: SelectableItem | null | undefined): void {
  if (!item) return;
  const sel = selection();
  const key = selKey(item);
  if (sel.keys[key]) {
    delete sel.keys[key];
    sel.items = sel.items.filter((other) => selKey(other) !== key);
  } else {
    sel.keys[key] = 1;
    sel.items.push(item);
  }
  syncSelBar();
  applySelMarks();
}

/**
 * What the current page can select, read from the DOM: cards and table rows
 * both carry `__sdrItem`, so "this page" is always exactly what the reader
 * sees, without a second list to keep in step with every view.
 */
export function pageSelItems(): SelectableItem[] {
  const content = pageState.refs.content;
  if (!content) return [];
  const out: SelectableItem[] = [];
  content
    .querySelectorAll(".scene-card, .sdr-scene-table tbody tr, .sdr-dp-mini")
    .forEach((node) => {
      const item = (node as ItemNode).__sdrItem;
      if (item) out.push(item);
    });
  return out;
}

export function syncSelBar(): void {
  const refs = pageState.refs;
  const count = refs.selCount;
  if (!count) return;
  const sel = selection();
  const total = sel.items.length;
  const pageN = pageSelItems().length;
  let scenes = 0;
  let performers = 0;
  for (const item of sel.items) {
    if (selKind(item) === "performer") performers++;
    else scenes++;
  }

  if (sel.busy) {
    count.innerHTML = "";
    const node = document.createElement("b");
    node.className = "sdr-dp-selprog";
    node.textContent = progress || "…";
    count.appendChild(node);
  } else {
    // "N on page" is deliberately quiet: it stops "selected" from reading as
    // "selected across every page". The overview mixes scenes and performers on
    // one page, so it splits the count instead — "Selected 3" matches neither
    // kind of card on screen (2026-10-29). The word "Selected" is its own span
    // so a narrow screen can hide it and keep the number, as the tab does
    // (2026-10-30).
    const label = `<span class="sdr-dp-selcount-lb">${t("dp.sel.selected")}</span>`;
    const detail =
      scenes && performers
        ? t("dp.sel.mix", { scenes, performers })
        : t("dp.sel.onPage", { n: pageN });
    count.innerHTML = `<b>${total}</b>${label}<i>· ${detail}</i>`;
  }

  const ignoreButton = refs.selIgnore as HTMLButtonElement | null;
  if (ignoreButton) ignoreButton.disabled = !total || sel.busy;
  // Following only applies to performers; with scenes only the button greys
  // out instead of disappearing, which would make the group jump.
  const followButton = refs.selFollow as HTMLButtonElement | null;
  if (followButton) followButton.disabled = !performers || sel.busy;
  const allButton = refs.selAll as HTMLButtonElement | null;
  if (allButton) {
    // The tick icon is the state: filled when the page is fully selected.
    const allOn = pageN > 0 && total >= pageN;
    allButton.classList.toggle("on", allOn);
    allButton.innerHTML = allOn ? I.selectOn : I.select;
    allButton.title = allOn ? t("dp.sel.deselectPage") : t("dp.sel.selectPage");
  }
}

/** Sets the progress line the selection bar shows while a batch runs. */
export function setSelProgress(text: string): void {
  progress = text;
  syncSelBar();
}

export function applySelMarks(): void {
  const content = pageState.refs.content;
  const page = pageState.refs.page;
  if (!content) return;
  if (page) page.classList.toggle("is-selecting", pageState.sel.on);
  if (!pageState.sel.on) return;

  const mark = (node: Element, boxHost: Element | null): void => {
    const item = (node as ItemNode).__sdrItem;
    if (!item) return;
    const on = selHas(item);
    node.classList.toggle("is-sel", on);
    if (!boxHost) return;
    let box = boxHost.querySelector(".sdr-dp-selbox");
    if (!box) {
      box = el("span", "sdr-dp-selbox");
      boxHost.appendChild(box);
    }
    box.innerHTML = on ? I.check : "";
  };

  content.querySelectorAll(".scene-card").forEach((card) => {
    mark(card, card as HTMLElement);
  });
  // The list mode has no card to put the tick on, so the tick sits on the
  // cover cell and the whole row gets a muted background.
  content.querySelectorAll(".sdr-scene-table tbody tr").forEach((row) => {
    mark(row, row.querySelector("td"));
  });
  // Performer mini-cards: the tick sits in the top-left corner, over the
  // avatar's edge; the row layout itself does not move.
  content.querySelectorAll(".sdr-dp-mini").forEach((card) => {
    mark(card, card as HTMLElement);
  });
}

export function enterSel(): void {
  const sel = selection();
  if (sel.on || sel.busy) return;
  sel.on = true;
  sel.keys = {};
  sel.items = [];
  chromeSync();
  applySelMarks();
}

/**
 * Leaving does not repaint the content: the data is the same before and after
 * selection, and rebuilding the DOM would only lose the scroll position.
 */
export function exitSel(): void {
  const sel = selection();
  if (!sel.on) return;
  sel.on = false;
  sel.keys = {};
  sel.items = [];
  progress = "";
  pageState.refs.page?.classList.remove("is-selecting");
  const content = pageState.refs.content;
  if (content) {
    content.querySelectorAll(".sdr-dp-selbox").forEach((node) => {
      node.remove();
    });
    content.querySelectorAll(".is-sel").forEach((node) => {
      node.classList.remove("is-sel");
    });
  }
  chromeSync();
  // Only this bar writes the count text. A batch import may have replaced it
  // with a progress line, so leaving has to write it back or the next entry
  // would show the old progress before anything is selected.
  syncSelBar();
}

export function selAllPage(): void {
  const page = pageSelItems();
  if (!page.length) return;
  const sel = selection();
  const allOn = page.every(selHas);
  // Anything left over from another view is kept (the normal paths exit
  // selection first; this is defensive).
  const keep = sel.items.filter((item) => page.indexOf(item) === -1);
  sel.items = keep.slice();
  sel.keys = {};
  for (const item of keep) sel.keys[selKey(item)] = 1;
  if (!allOn) {
    for (const item of page) {
      sel.keys[selKey(item)] = 1;
      sel.items.push(item);
    }
  }
  syncSelBar();
  applySelMarks();
}

// ── Batch ignore (§8): scenes and performers split, each has its own store ──

export function batchIgnoreSelected(): void {
  const sel = selection();
  const items = sel.items.slice();
  if (!items.length || !ignoreStore()) return;
  const sceneKeys: string[] = [];
  const performerKeys: string[] = [];
  let dropped = 0;
  let failed = 0;
  let already = 0;

  for (const item of items) {
    if (selKind(item) === "performer") {
      const performer = item.performer || {};
      if (isPerformerIgnored(item.endpoint || "", performer.stashId || "")) {
        already++;
        continue;
      }
      const result = ignorePerformer({
        endpoint: item.endpoint,
        stashId: performer.stashId,
        name: performer.name,
        image: performer.image,
        aliases: performer.aliases,
        country: performer.country,
        birthdate: performer.birthdate,
        gender: performer.gender,
      });
      if (result.ok) {
        if (result.key) performerKeys.push(result.key);
      } else {
        failed++;
      }
      continue;
    }
    if (isSceneIgnored(item.endpoint || "", String(item.scene?.id || ""))) {
      already++;
      continue;
    }
    const result = ignoreSceneItem(item);
    if (result.ok) {
      if (result.key) sceneKeys.push(result.key);
      dropped += result.dropped || 0;
    } else {
      failed++;
    }
  }

  exitSel();
  try {
    window.dispatchEvent(new CustomEvent("sdr:ignore-changed"));
  } catch {
    /* the view keeps the items it has */
  }
  if (!sceneKeys.length && !performerKeys.length) {
    // Everything selected was already ignored: that is not a failed write, so
    // do not report it as one (2026-10-30).
    toast(
      already
        ? t("dp.sel.alreadyIgnored", { n: already })
        : t("dp.sel.ignoreFailed"),
      { duration: 6000 }
    );
    return;
  }
  const parts: string[] = [];
  if (sceneKeys.length) {
    parts.push(t("dp.sel.ignoredScenes", { n: sceneKeys.length }));
  }
  if (performerKeys.length) {
    parts.push(t("dp.sel.ignoredPerformers", { n: performerKeys.length }));
  }
  let message = parts.join(" / ");
  if (failed) message += ` · ${t("dp.sel.failed", { n: failed })}`;
  if (dropped) message += ` · ${t("dp.sel.dropped", { n: dropped })}`;
  toast(message, {
    actionText: t("dp.sel.undo"),
    duration: 6000,
    onAction: () => {
      for (const key of sceneKeys) removeIgnore("scenes", key);
      for (const key of performerKeys) removeIgnore("performers", key);
      try {
        window.dispatchEvent(new CustomEvent("sdr:ignore-changed"));
      } catch {
        /* nothing to restore if the event cannot be sent */
      }
    },
  });
}

// ── Batch follow (2026-10-29): only the selected performers ────────────────

export function batchFollowSelected(): void {
  const sel = selection();
  const items = sel.items.filter((item) => selKind(item) === "performer");
  if (!items.length) return;
  let count = 0;
  for (const item of items) {
    const performer = item.performer || {};
    if (!performer.stashId || followHas(performer.stashId)) continue;
    followToggle({
      stashId: performer.stashId,
      endpoint: item.endpoint || "",
      name: performer.name || "",
      image: performer.image || null,
      localId: performer.localId || null,
    });
    count++;
  }
  exitSel();
  emitUnread();
  toast(
    count
      ? t(count === 1 ? "dp.sel.followedOne" : "dp.sel.followedMany", {
          n: count,
        })
      : t("dp.sel.alreadyFollowing")
  );
}

/**
 * While selecting, a click on a card or row picks it instead of opening it.
 * The capture phase runs before the card's own open handlers (bubble phase),
 * and `preventDefault` stops a link from navigating.
 */
export function bindSelInteractions(content: HTMLElement): void {
  content.addEventListener(
    "click",
    (event) => {
      if (!pageState.sel.on) return;
      const target = event.target as Element | null;
      if (!target?.closest) return;
      const host = target.closest(
        ".scene-card, .sdr-scene-table tbody tr, .sdr-dp-mini"
      ) as ItemNode | null;
      if (!host?.__sdrItem) return;
      event.preventDefault();
      event.stopPropagation();
      selToggle(host.__sdrItem);
    },
    true
  );
}
