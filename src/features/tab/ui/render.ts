/**
 * The tab's renderer.
 *
 * It no longer builds markup and no longer fans out to several stores: one
 * pass computes the toolbar, the card page and the index, and publishes them
 * together. The whole pane is one React tree (`tab-pane.tsx`).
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
import { publishTabView } from "@/features/tab/state/tab-view";

let cardsRevision = 0;

/**
 * Publishes what the pane should show. An empty catalog is a legitimate
 * content state: the toolbar, the "0-0 of 0" index and an empty grid.
 */
export function renderTabContent(): void {
  const pane = document.querySelector<HTMLElement>(".sdr-tab-pane");
  if (!pane) return;
  // Selection scopes card positioning and row highlighting.
  pane.classList.toggle("is-selecting", !!selectionState.on);

  const filtered = getFilteredMissing();

  // The page slice, after the search filter. If the search emptied the
  // current page, fall back to the first one.
  let pageItems = filtered.slice(
    (_state.currentPage - 1) * _state.perPage,
    _state.currentPage * _state.perPage
  );
  if (pageItems.length === 0 && filtered.length > 0) {
    _state.currentPage = 1;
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

  publishTabView({
    toolbar: {
      visible: true,
      searchQuery: _state.searchQuery || "",
      sortDir: _state.sortDir,
      perPage: _state.perPage,
      zoom: _state.zoom,
      selecting: !!selectionState.on,
    },
    footer: {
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
    },
    cards: {
      visible: true,
      cards,
      zoom: _state.zoom,
      revision: ++cardsRevision,
    },
    errorText: _state.viewState === "fatal" ? _state.loadError || "" : "",
  });
}
