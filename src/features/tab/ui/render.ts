/**
 * The tab's renderer.
 *
 * It no longer builds markup: it decides what the current state should show and
 * publishes it to the state stores. The whole pane is one React tree
 * (`tab-pane.tsx`); the only DOM builder left on this path is the list table,
 * which `main.ts` mounts into the slot `tab-pane.tsx` provides.
 */
import { boxErrText } from "@/lib/errors";
import { t } from "@/lib/i18n";
import { selectionKey } from "@/data/scenes";
import { buildSceneCardView } from "@/features/tab/data/scene-card-view";
import {
  failedSources,
  getFilteredMissing,
  hiddenIgnoredCount,
  isItemIgnored,
  sourceLabel,
} from "@/features/tab/data/sources";
import { selectionHas, selectionState } from "@/features/tab/selection";
import { ignoredPerformerHit, findEntryVisible } from "@/features/tab/find";
import {
  currentViewState,
  sessionState as _state,
} from "@/features/tab/state/session";
import { updateTabCards } from "@/features/tab/state/tab-cards";
import { updateTabControls } from "@/features/tab/state/tab-controls";
import { updateTabFooter } from "@/features/tab/state/tab-footer";
import {
  type PanelKind,
  type TabPanelState,
  updateTabPanel,
} from "@/features/tab/state/tab-panel";
import { updateTabTable } from "@/features/tab/state/tab-table";
import { updateTabView } from "@/features/tab/state/tab-view";
import { sourceFailure } from "./panel";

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
    showFindEntry: findEntryVisible(vs),
    findOpen:
      !!_state.findOpen &&
      (vs === "no-ids" ||
        vs === "empty" ||
        vs === "no-match" ||
        vs === "ignored-hidden"),
    revision: ++panelRevision,
  };
}

/**
 * Publishes what the pane should show. Every state is reset first, then the
 * one surface that applies is made visible.
 */
export function renderTabContent(): void {
  const pane = document.querySelector<HTMLElement>(".sdr-tab-pane");
  if (!pane) return;
  // Selection scopes card positioning, row highlighting and pager visibility.
  pane.classList.toggle("is-selecting", !!selectionState.on);

  updateTabFooter({ visible: false });
  updateTabPanel({ visible: false });
  updateTabCards({ visible: false });
  updateTabTable({ visible: false });
  updateTabControls({ visible: false });

  // The performer itself is ignored → the pane shows only the notice.
  const ignoredHit = ignoredPerformerHit(
    _state.performerStashIds as Array<{
      endpoint?: string | null;
      stash_id?: string | number | null;
    }>
  );
  updateTabView({ ignoredHit });
  if (ignoredHit) return;

  // The toolbar only means something when there are cards to filter or lay out.
  const panelState = currentViewState();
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

  if (panelState !== "content") {
    updateTabPanel(panelDataFor(panelState as PanelKind));
    return;
  }

  // The search narrowed the cache to nothing → the no-match panel, unless the
  // real cause is that everything is ignored.
  const filtered = getFilteredMissing();
  if (filtered.length === 0) {
    const ignoredHidden = _state.showIgnored ? 0 : hiddenIgnoredCount();
    updateTabPanel(
      panelDataFor(ignoredHidden > 0 ? "ignored-hidden" : "no-match")
    );
    return;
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

  if (_state.displayMode === "list") {
    updateTabTable({ visible: true, items: pageItems });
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
