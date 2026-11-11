/**
 * The tab's renderer.
 *
 * One pass computes the toolbar, the card page and the index, and publishes
 * them together. The whole pane is one React tree (`tab-pane.tsx`).
 *
 * Two modes: until the whole filmography is stored, the server returns one
 * page and the pager counts "source total − owned"; once `Scan` has stored it
 * all, the page slice, the search and the sort are local.
 */
import { selectionKey } from "@/data/scenes";
import { t } from "@/lib/i18n";
import { kindOf } from "@/stores/decisions";
import { buildSceneCardView } from "@/ui/scene-card-view";
import {
  getFilteredMissing,
  isItemIgnored,
  knownPageCount,
  missingTotal,
} from "@/features/tab/data/sources";
import { getSelection, selectionHas } from "@/features/tab/selection";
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
  pane.classList.toggle("is-selecting", !!getSelection().on);

  const local = _state.tabComplete;
  const filtered = getFilteredMissing();
  const total = missingTotal();

  // The page slice: local when the whole list is stored, otherwise the page
  // the server just returned.
  let pageItems: typeof filtered;
  if (local) {
    pageItems = filtered.slice(
      (_state.currentPage - 1) * _state.perPage,
      _state.currentPage * _state.perPage
    );
    if (pageItems.length === 0 && filtered.length > 0) {
      _state.currentPage = 1;
      pageItems = filtered.slice(0, _state.perPage);
    }
  } else {
    pageItems = filtered;
  }

  const searching = local && (_state.searchQuery || "").trim().length > 0;
  const pageCount = Math.max(1, Math.ceil(total / _state.perPage));
  // How far the pager's jumps may go: the pages the stored rows cover whole.
  // A jump past them is a read that walks the source for a slice it cannot
  // reach (the walk stops at the stream's ceiling and the page comes back
  // empty), so the jump control stops at the loaded edge while "next" still
  // walks on.
  const knownPages = knownPageCount();

  const notice = sourceNoticeText();
  const cards = pageItems.map((entry) => ({
    key: selectionKey(entry),
    item: entry,
    selected: selectionHas(entry),
    view: buildSceneCardView(entry, {
      zoom: _state.zoom,
      sourceCount: (_state.queryBoxes || []).length,
      showIgnored: _state.sceneState === "ignored",
      ignored: isItemIgnored(entry),
      decision: kindOf(
        String(entry.endpoint ?? ""),
        String(entry.scene?.id ?? "")
      ),
    }),
  }));

  publishTabView({
    toolbar: {
      // The first read hides the whole chrome: the toolbar arrives with the
      // content instead of flashing above the loading panel.
      visible: _state.viewState !== "loading",
      searchQuery: _state.searchQuery || "",
      sortDir: _state.sortDir,
      perPage: _state.perPage,
      zoom: _state.zoom,
      selecting: !!getSelection().on,
      filterable: local,
      releasedOnly: _state.releasedOnly,
      cacheOnly: _state.cacheOnly,
      sceneState: _state.sceneState,
      sourceOptions: _state.sourceOptions,
      sourceEndpoint: _state.sourceEndpoint,
    },
    footer: {
      visible: true,
      page: _state.currentPage,
      pageCount,
      knownPages,
      total,
      discovered: local ? filtered.length : pageItems.length,
      perPage: _state.perPage,
      searching,
      cached: _state.filteredCount,
      reach: total,
      complete: local,
      confirmedAt: _state.tabFetchedAt,
      // A page read, or the first read of the entity: the pane shows Stash's
      // loading panel and hides the index while it runs.
      loading: !!_state.pageLoading || _state.viewState === "loading",
    },
    cards: {
      visible: true,
      cards,
      zoom: _state.zoom,
      revision: ++cardsRevision,
    },
    // A failed read leaves the strip up — including a page that could not be
    // fetched, which otherwise looked like a click that did nothing.
    errorText: _state.loadError || "",
    sourceNotice: notice.title,
    sourceNoticeHint: notice.hint,
  });
}

/**
 * Why there is nothing to ask for.
 *
 * A read that finds no usable source ends in `viewState: ""`, before any page
 * is requested; a catalogue with zero rows is `"empty"` instead and says
 * nothing. The two blank cases are worded apart: no link at all is a fact
 * about the entity, links that no enabled source matches is a fact about the
 * settings.
 */
function sourceNoticeText(): { title: string; hint: string } {
  const none = { title: "", hint: "" };
  if (!_state.loadInitiated || _state.loadError) return none;
  if (_state.viewState !== "" || (_state.queryBoxes || []).length > 0) {
    return none;
  }
  return _state.entityLinks > 0
    ? {
        title: t("tab.source.notEnabled"),
        hint: t("tab.source.notEnabledHint"),
      }
    : { title: t("tab.source.noLink"), hint: t("tab.source.noLinkHint") };
}
