/**
 * The tab's renderer.
 *
 * It decides which surface owns the current state: the React panel for every
 * non-content state, the React grid or the DOM table for the page itself, and
 * the DOM lookup block for the find flow. What it cannot build yet (the find
 * block, the ignored-performer pane, the table) is registered by `main.ts`
 * through `setTabRenderHandlers` and shrinks as those move out.
 */
import { boxErrText } from "@/lib/errors";
import { t } from "@/lib/i18n";
import type { MissingSceneItem } from "@/features/tab/data/types";
import {
  brandNameForEndpoint,
  getFilteredMissing,
  hiddenIgnoredCount,
  isItemIgnored,
} from "@/features/tab/data/sources";
import { buildSceneCardView } from "@/features/tab/data/scene-card-view";
import { selectionKey } from "@/data/scenes";
import {
  bindSelection,
  selectionHas,
  selectionPaint,
  selectionState,
} from "@/features/tab/selection";
import type { ViewState } from "@/features/tab/state/session";
import { sessionState as _state } from "@/features/tab/state/session";
import { updateTabCards } from "@/features/tab/state/tab-cards";
import { updateTabControls } from "@/features/tab/state/tab-controls";
import { updateTabFooter } from "@/features/tab/state/tab-footer";
import {
  type PanelKind,
  type TabPanelState,
  updateTabPanel,
} from "@/features/tab/state/tab-panel";
import { makeChip, makePanelBtn } from "./bits";
import { mountTabFooter } from "./footer";
import { mountTabPanel, sourceFailure } from "./panel";
import { mountTabCards } from "./scene-card";
import { mountTabToolbar } from "./toolbar";

export interface TabRenderHandlers {
  /** Whether the performer is on the ignore list, and the pane to show if so. */
  ignoredPerformerHit(stashIds: unknown[]): unknown;
  mountIgnoredPerformerPane(container: Element, hit: unknown): void;
  /** The React inline lookup: its block and its content-state entry button. */
  mountFindBlock(container: Element): void;
  mountFindEntry(container: Element, size: string, kind: string): void;
  findEntryVisible(vs: string): boolean;
  /** List mode still renders the legacy table. */
  buildSceneTable(items: MissingSceneItem[]): HTMLElement;
  setWindowRelaxed(on: boolean): void;
  setIgnoredShown(on: boolean): void;
  retryLoad(): void;
}

let handlers: TabRenderHandlers | null = null;

export function setTabRenderHandlers(next: TabRenderHandlers): void {
  handlers = next;
}

/** The panel state to show when the load has not produced one yet. */
export function resolveViewState(): ViewState | "idle" {
  if (_state.viewState) return _state.viewState;
  return _state.loadInitiated ? "empty" : "idle";
}

/** Sources that failed in the current round (brand name + failure kind). */
export function failedSources(): Array<{ name: string; kind: string }> {
  const out: Array<{ name: string; kind: string }> = [];
  for (const box of _state.queryBoxes ?? []) {
    const status = _state.boxStatus[box.endpoint];
    if (status && !status.ok) {
      out.push({ name: sourceLabel(box), kind: status.kind });
    }
  }
  return out;
}

export function sourceLabel(box: { endpoint: string; name?: string }): string {
  return brandNameForEndpoint(box.endpoint, box.name || box.endpoint);
}

let panelRevision = 0;
let cardsRevision = 0;

function panelDataFor(vs: PanelKind): TabPanelState {
  const sources: TabPanelState["sources"] = [];
  const sourceButtons: TabPanelState["sourceButtons"] = [];

  if (vs === "loading" || vs === "idle") {
    for (const box of _state.queryBoxes || []) {
      const status = _state.boxStatus[box.endpoint];
      const fetched = _state.boxFetched[box.endpoint] || 0;
      sources.push({
        name: sourceLabel(box),
        dotKind: status && !status.ok ? "warn" : status?.ok ? "ok" : "pending",
        status:
          status && !status.ok
            ? sourceFailure(status.kind)
            : status?.ok
              ? t("panel.source.fetched", { count: fetched })
              : t("panel.source.querying"),
        warn: !!(status && !status.ok),
      });
    }
  } else if (vs === "net-fail" || vs === "empty") {
    for (const failure of failedSources()) {
      sources.push({
        name: failure.name,
        dotKind: "warn",
        status: boxErrText(failure.kind),
        warn: true,
      });
    }
  } else if (vs === "no-ids") {
    for (const box of _state.allBoxes || []) {
      sources.push({
        name: sourceLabel(box),
        dotKind: "warn",
        status: t("panel.source.notLinked"),
        warn: true,
      });
    }
  }

  if (vs === "empty") {
    (_state.queryBoxes || []).forEach((box, index) => {
      sourceButtons.push({
        name: sourceLabel(box),
        endpoint: box.endpoint,
        primary: _state.droppedByWindow === 0 && index === 0,
      });
    });
  }

  return {
    visible: true,
    kind: vs,
    sources,
    progress: vs === "loading" || vs === "idle",
    foundCount: _state.cachedMissing.length,
    errorText: _state.loadError || "",
    editWatching: !!_state.editWatching,
    editWatchMissing: !!_state.editWatchMissing,
    droppedByWindow: _state.droppedByWindow || 0,
    ignoredCount: hiddenIgnoredCount(),
    searching: !!(_state.searchQuery || "").trim(),
    preferredFallback: !!_state.preferredFallback,
    preferredLabel: _state.preferredBoxLabel || "",
    entityType: _state.entityType,
    sourceButtons,
    showFindEntry: handlers?.findEntryVisible(vs) ?? false,
    findOpen:
      !!_state.findOpen &&
      (vs === "no-ids" ||
        vs === "empty" ||
        vs === "no-match" ||
        vs === "ignored-hidden"),
    revision: ++panelRevision,
  };
}

/** Creates the React hosts once per pane and returns the DOM container. */
function ensureTabDomHost(pane: HTMLElement): HTMLElement {
  let toolbarHost = pane.querySelector<HTMLElement>(".sdr-tab-toolbar-host");
  if (!toolbarHost) {
    toolbarHost = document.createElement("div");
    toolbarHost.className = "sdr-tab-toolbar-host";
    pane.appendChild(toolbarHost);
    mountTabToolbar(toolbarHost);
  }

  let panelHost = pane.querySelector<HTMLElement>(".sdr-tab-panel-host");
  if (!panelHost) {
    panelHost = document.createElement("div");
    panelHost.className = "sdr-tab-panel-host";
    pane.appendChild(panelHost);
    mountTabPanel(panelHost);
  }

  let indexHost = pane.querySelector<HTMLElement>(".sdr-tab-index-host");
  if (!indexHost) {
    indexHost = document.createElement("div");
    indexHost.className = "sdr-tab-index-host";
    pane.appendChild(indexHost);
    mountTabFooter(indexHost, "index");
  }

  let host = pane.querySelector<HTMLElement>(".sdr-tab-dom");
  if (!host) {
    host = document.createElement("div");
    host.className = "sdr-tab-dom";
    pane.appendChild(host);
  }

  let cardsHost = pane.querySelector<HTMLElement>(".sdr-tab-cards-host");
  if (!cardsHost) {
    cardsHost = document.createElement("div");
    cardsHost.className = "sdr-tab-cards-host";
    pane.appendChild(cardsHost);
    mountTabCards(cardsHost);
  }

  let footerHost = pane.querySelector<HTMLElement>(".sdr-tab-footer-host");
  if (!footerHost) {
    footerHost = document.createElement("div");
    footerHost.className = "sdr-tab-footer-host";
    pane.appendChild(footerHost);
    mountTabFooter(footerHost, "pager");
  }

  return host;
}

/** The one entry point every action calls after changing state. */
export function renderTabContent(): void {
  // Drop hover popovers orphaned by the previous render.
  document
    .querySelectorAll(".popover.hover-popover-content")
    .forEach((popover) => {
      popover.remove();
    });

  const pane = document.querySelector<HTMLElement>(".sdr-tab-pane");
  if (!pane) return;
  const host = ensureTabDomHost(pane);
  host.innerHTML = "";
  // Panels return early; the footer and the React panel hide until the content
  // path (or a React panel state) publishes.
  updateTabFooter({ visible: false });
  updateTabPanel({ visible: false });
  updateTabCards({ visible: false });
  // Selection scopes card positioning, row highlighting and pager visibility.
  pane.classList.toggle("is-selecting", !!selectionState.on);

  const hit = handlers?.ignoredPerformerHit(
    _state.performerStashIds as unknown[]
  );
  if (hit && handlers) {
    const ignoredHost = document.createElement("div");
    host.appendChild(ignoredHost);
    handlers.mountIgnoredPerformerPane(ignoredHost, hit);
    return;
  }

  // The toolbar only means something when there are cards to filter or lay out;
  // the fallback panels carry their own actions instead.
  const panelState = resolveViewState();
  const showToolbar = panelState === "content" || panelState === "no-match";

  updateTabControls({
    visible: showToolbar,
    searchQuery: _state.searchQuery || "",
    sortDir: _state.sortDir,
    perPage: _state.perPage,
    displayMode: _state.displayMode,
    zoom: _state.zoom,
    selecting: !!selectionState.on,
  });

  // ── Non-content states → a single panel instead of bare text ──
  if (panelState !== "content") {
    updateTabPanel(panelDataFor(panelState as PanelKind));
    return;
  }

  // The search narrowed the cache to nothing → the no-match panel. Decided
  // before the meta row, otherwise the lookup block would render twice.
  const filtered = getFilteredMissing();
  if (filtered.length === 0) {
    const ignoredHidden = _state.showIgnored ? 0 : hiddenIgnoredCount();
    updateTabPanel(
      panelDataFor(ignoredHidden > 0 ? "ignored-hidden" : "no-match")
    );
    return;
  }

  // One meta row above the cards, in a fixed order: window-relaxed chip and its
  // restore button → ignored chip and its hide button → preferred-source
  // fallback chip and the lookup entry. Only applicable parts are rendered,
  // grouped in pairs so a narrow viewport wraps instead of overflowing.
  if (_state.windowRelaxed || _state.preferredFallback || _state.showIgnored) {
    const metaRow = document.createElement("div");
    metaRow.className = "sdr-window-row";

    const windowGroup = document.createElement("div");
    windowGroup.className = "sdr-window-group";
    const fallbackGroup = document.createElement("div");
    fallbackGroup.className = "sdr-window-group";

    if (_state.windowRelaxed) {
      windowGroup.appendChild(makeChip(t("tab.window.unlimited"), "muted"));
      const restore = makePanelBtn(
        t("tab.window.restore", {
          recent: _state.cfgRecentDays,
          preview: _state.cfgPreviewDays,
        }),
        "secondary",
        "sm"
      );
      restore.onclick = () => handlers?.setWindowRelaxed(false);
      windowGroup.appendChild(restore);
    }

    // Ignored scenes are back on screen: say so, or it reads as a bug.
    if (_state.showIgnored) {
      windowGroup.appendChild(makeChip(t("tab.ignored.shown"), "muted"));
      const hideAgain = makePanelBtn(t("tab.ignored.hide"), "secondary", "sm");
      hideAgain.onclick = () => handlers?.setIgnoredShown(false);
      windowGroup.appendChild(hideAgain);
    }

    // The preferred source had no id for this entity, so the others were
    // queried; a silent fallback reads as "the setting does nothing".
    if (_state.preferredFallback) {
      const fallbackChip = makeChip(
        t("tab.preferred.fallback", { label: _state.preferredBoxLabel }),
        "muted"
      );
      fallbackChip.title = t("tab.preferred.fallback.title");
      fallbackGroup.appendChild(fallbackChip);
      if (handlers?.findEntryVisible("content")) {
        const entryHost = document.createElement("div");
        fallbackGroup.appendChild(entryHost);
        handlers.mountFindEntry(entryHost, "sm", "secondary");
      }
    }

    if (windowGroup.children.length) metaRow.appendChild(windowGroup);
    if (fallbackGroup.children.length) metaRow.appendChild(fallbackGroup);
    host.appendChild(metaRow);

    // Only the content state renders it here; the panels render their own copy.
    if (_state.findOpen && handlers) {
      const findHost = document.createElement("div");
      host.appendChild(findHost);
      handlers.mountFindBlock(findHost);
    }
  }

  // Partial failure: cards are shown, but name the source that is missing.
  const partialFailures = failedSources();
  if (partialFailures.length) {
    const noticeBar = document.createElement("div");
    noticeBar.className = "sdr-notice-bar";
    const noticeText = document.createElement("span");
    noticeText.className = "sdr-notice-text";
    noticeText.textContent =
      partialFailures
        .map((failure) =>
          t("tab.partial.failed", {
            name: failure.name,
            kind: boxErrText(failure.kind),
          })
        )
        .join(t("tab.partial.separator")) + t("tab.partial.suffix");
    noticeBar.appendChild(noticeText);
    const retry = makePanelBtn(t("tab.partial.retry"), "secondary", "sm");
    retry.onclick = () => handlers?.retryLoad();
    noticeBar.appendChild(retry);
    host.appendChild(noticeBar);
  }

  // The page slice, after the search filter.
  let start = (_state.currentPage - 1) * _state.perPage;
  let pageItems = filtered.slice(start, start + _state.perPage);
  if (pageItems.length === 0 && filtered.length > 0) {
    // The search removed the current page — go back to page 1.
    _state.currentPage = 1;
    start = 0;
    pageItems = filtered.slice(0, _state.perPage);
  }

  const searching = (_state.searchQuery || "").trim().length > 0;
  // Pages the local cache already covers — known even mid-lazy-load.
  const knownPages = Math.max(1, Math.ceil(filtered.length / _state.perPage));
  const totalPages =
    searching || _state.allLoaded
      ? knownPages
      : Math.max(knownPages, _state.currentPage + 1);

  const ignoredShown =
    _state.allLoaded && !searching && _state.showIgnored
      ? hiddenIgnoredCount()
      : 0;
  updateTabFooter({
    visible: true,
    page: _state.currentPage,
    pageCount: totalPages,
    knownPages,
    total: filtered.length,
    discovered: _state.cachedMissing.length,
    perPage: _state.perPage,
    ignoredShown,
    searching,
    allLoaded: _state.allLoaded,
    loadingPage: _state.loadingPage,
  });

  // The selection bar lives in the toolbar; no separate row is inserted here.
  if (_state.displayMode === "list") {
    updateTabCards({ visible: false });
    if (!handlers) return;
    const table = handlers.buildSceneTable(pageItems);
    const rows = table.querySelectorAll<HTMLElement>("tbody tr");
    for (
      let index = 0;
      index < rows.length && index < pageItems.length;
      index++
    ) {
      const row = rows[index];
      const entry = pageItems[index];
      if (row && entry) {
        (row as HTMLElement & { __sdrItem?: MissingSceneItem }).__sdrItem =
          entry;
      }
    }
    host.appendChild(table);
    bindSelection(table);
    if (selectionState.on) selectionPaint();
    return;
  }

  const cards = pageItems.map((entry) => ({
    key: selectionKey(entry),
    item: entry,
    selected: selectionHas(entry),
    view: buildSceneCardView(entry, {
      zoom: _state.zoom,
      sourceCount: (_state.queryBoxes || []).length,
      showIgnored: !!_state.showIgnored,
      ignored: isItemIgnored(entry),
    }),
  }));
  updateTabCards({
    visible: true,
    cards,
    zoom: _state.zoom,
    revision: ++cardsRevision,
  });
}
