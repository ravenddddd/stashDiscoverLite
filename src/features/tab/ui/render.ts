/**
 * The tab's renderer.
 *
 * It no longer builds markup: it decides what the current state should show and
 * publishes it to the state stores. The whole pane is one React tree
 * (`tab-pane.tsx`); the only DOM builder left on this path is the list table,
 * which `main.ts` mounts into the slot `tab-pane.tsx` provides.
 */
import { selectionKey } from "@/data/scenes";
import { buildSceneCardView } from "@/features/tab/data/scene-card-view";
import {
  getFilteredMissing,
  hiddenIgnoredCount,
  isItemIgnored,
} from "@/features/tab/data/sources";
import { selectionHas, selectionState } from "@/features/tab/selection";
import { sessionState as _state } from "@/features/tab/state/session";
import { updateTabCards } from "@/features/tab/state/tab-cards";
import { updateTabControls } from "@/features/tab/state/tab-controls";
import { updateTabFooter } from "@/features/tab/state/tab-footer";
import { updateTabView } from "@/features/tab/state/tab-view";

let cardsRevision = 0;

/**
 * Publishes what the pane should show: the toolbar, the card page and the
 * index, for a catalog read that may legitimately be empty.
 */
export function renderTabContent(): void {
  const pane = document.querySelector<HTMLElement>(".sdr-tab-pane");
  if (!pane) return;
  // Selection scopes card positioning, row highlighting and pager visibility.
  pane.classList.toggle("is-selecting", !!selectionState.on);

  updateTabFooter({ visible: false });
  updateTabCards({ visible: false });
  updateTabControls({ visible: false });

  updateTabView({
    errorText: _state.viewState === "fatal" ? _state.loadError || "" : "",
  });

  updateTabControls({
    visible: true,
    searchQuery: _state.searchQuery || "",
    sortDir: _state.sortDir,
    perPage: _state.perPage,
    zoom: _state.zoom,
    selecting: !!selectionState.on,
  });

  // Empty is a legitimate content state: the catalog has nothing for this
  // entity, and the pane shows the native "0-0 of 0".
  const filtered = getFilteredMissing();

  // The page slice, after the search filter. An empty result still shows the
  // toolbar, the "0-0 of 0" index and an empty grid.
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
