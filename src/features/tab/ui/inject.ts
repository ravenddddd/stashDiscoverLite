/**
 * Getting the Discover tab into Stash's tab bar, and keeping the address in
 * step with it.
 *
 * Stash is a React SPA whose router does not know about the plugin's tab, so
 * the tab is inserted by hand next to the native ones, and activation is
 * mirrored onto the native classes (Stash will not re-render for it). The same
 * click handler is what restores a native tab when React skips a re-render.
 */
import { t } from "@/lib/i18n";
import { pageFromSearch } from "@/lib/url";
import { iconSvg } from "@/native/stash";
import { layoutCardGrid } from "@/ui/scene-list/grid";
import {
  applyPendingPage,
  confirmTabHeadOnShow,
  loadMissingScenes,
} from "@/features/tab/controller";
import {
  type EntityType,
  sessionState as _state,
} from "@/features/tab/state/session";
import { subscribeTabView } from "@/features/tab/state/tab-view";
import {
  includeUpcomingFromSearch,
  withUpcomingParam,
} from "@/config/released-preference";
import {
  type SceneStateFilter,
  sceneStateFromSearch,
  withSceneStateParam,
} from "@/config/scene-state";
import { withEndpointParam } from "@/features/tab/route";
import { criteriaFromSearch, withCriteriaParams } from "@/ui/scene-filter/host";
import {
  discoverPageUrl,
  discoverPathBase,
  discoverTabRequested,
  discoverUrl,
  isPerformerPath,
  isStudioPath,
  isTagPath,
  performerIdFrom,
  replaceUrlSilently,
  studioIdFrom,
  tagIdFrom,
} from "@/features/tab/route";
import { renderTabContent } from "./render";
import { mountTabPane, unmountTabPane } from "./tab-pane";

type WatchableNav = HTMLElement & { _sdlWatchBound?: boolean };

let tabInjected = false;
let tabPerformerId: string | null = null;
/** The type the injected tab belongs to; ids are per-table, not global. */
let tabEntityType: EntityType | null = null;
let previousLink: Element | null = null;
let previousPane: Element | null = null;

/**
 * The count beside the tab's label, in Stash's own tab shape
 * (`TabTitleCounter`: message + a pill badge, none at zero).
 *
 * The pane's total is published by the renderer, so the badge follows the
 * footer without a second query: the same number the index line counts.
 */
let tabBadge: HTMLElement | null = null;
let countTimer: ReturnType<typeof setTimeout> | null = null;

function paintTabCount(total: number): void {
  const badge = tabBadge;
  if (!badge) return;
  // Bootstrap's `.badge` sets a display of its own, which beats the `hidden`
  // attribute's user-agent rule; hide it inline.
  badge.style.display = total > 0 ? "" : "none";
  if (!(total > 0)) return;
  badge.textContent = new Intl.NumberFormat().format(total);
  badge.setAttribute("data-value", String(total));
}

subscribeTabView((state) => paintTabCount(state.footer.total));

/**
 * Reads the tab's data once the page has settled, so the badge carries its
 * count before the reader opens the tab (Stash's own tabs show theirs from
 * the entity query). It is the same read the tab does when opened, moved a
 * moment earlier; opening the tab in the meantime cancels it by marking the
 * load started.
 */
function scheduleCountLoad(performerId: string): void {
  if (countTimer) clearTimeout(countTimer);
  if (_state.loadInitiated) return;
  countTimer = setTimeout(() => {
    countTimer = null;
    if (_state.performerId !== performerId || _state.loadInitiated) return;
    void loadMissingScenes();
  }, 800);
}

/**
 * A deep link's query does not survive Stash's redirect to its default tab, so
 * the intent is read from the navigation entry instead of the live location.
 */
export interface TabIntent {
  kind: "performer" | "studio" | "tag";
  id: string;
  /** The page the deep link named (`&p=5`), if it named one. */
  page: number | null;
  /**
   * The released filter's page layer, from the address Stash redirected away
   * from (its redirect drops the query, so the intent has to carry it).
   */
  upcoming: boolean | null;
  /** The source the address named, if it named one. */
  endpoint: string | null;
  /** The tri-state scene filter the address named, if it named one. */
  sceneState: SceneStateFilter | null;
  /**
   * The filter dialog's criteria, as the address `c` values. The redirect
   * drops the query, so without these a shared filtered link opens unfiltered.
   */
  criteria: string[];
}

/** The `endpoint` parameter's value, or null when the address names none. */
function endpointFromUrlSearch(search: string): string | null {
  try {
    const value = new URLSearchParams(search || "").get("endpoint") ?? "";
    return value.trim() || null;
  } catch {
    return null;
  }
}

export function captureTabIntent(rawHref?: string): TabIntent | null {
  try {
    const href =
      rawHref ??
      (performance.getEntriesByType?.("navigation") ?? [])[0]?.name ??
      location.href;
    const url = new URL(href);
    if (!discoverTabRequested(url.search)) return null;
    const tag = isTagPath(url);
    const studio = isStudioPath(url);
    const id = tag
      ? tagIdFrom(url)
      : studio
        ? studioIdFrom(url)
        : performerIdFrom(url);
    if (!id) return null;
    return {
      kind: tag ? "tag" : studio ? "studio" : "performer",
      id,
      page: pageFromSearch(url.search),
      upcoming: includeUpcomingFromSearch(url.search),
      endpoint: endpointFromUrlSearch(url.search),
      sceneState: sceneStateFromSearch(url.search),
      criteria: criteriaFromSearch(url.search),
    };
  } catch {
    return null;
  }
}

let tabIntent: TabIntent | null = captureTabIntent();

/** Called when navigation leaves the performer/studio pages. */
export function resetTabInjection(): void {
  tabInjected = false;
  tabPerformerId = null;
  tabEntityType = null;
  // Page-layer values: the next entity's tab starts from the defaults. The
  // toolbar's released-only and source switches are page state too (the
  // address carries them), so they are not carried over to another entity.
  _state.pageIncludeUpcoming = null;
  _state.pageEndpoint = null;
  _state.pageSceneState = null;
  // The filter's page layer: the next entity's tab starts unfiltered unless
  // its own address (or its own deep link) names criteria.
  _state.criteria = [];
  _state.sceneState = "normal";
  _state.releasedOnly = true;
  // The cache-only switch is page-layer too. It had no clearing path at all,
  // so an entity change carried it over: the next page read (and the address
  // written after it) stayed cache-only even though its URL never said so.
  _state.pageCacheOnly = null;
  _state.cacheOnly = false;
  // The old number belongs to the entity we are leaving; the next page shows
  // its own only once the read answers (the injection paints nothing until
  // then). Cleared here rather than left on screen for the new page.
  if (tabBadge) {
    tabBadge.textContent = "";
    tabBadge.removeAttribute("data-value");
    tabBadge.style.display = "none";
  }
  tabBadge = null;
  if (countTimer) clearTimeout(countTimer);
  countTimer = null;
}

export function ensureTabInjected(): void {
  // The plugin's own page renders a detail layout of its own; it is never a
  // native performer/studio/tag page, whatever its URL segment says.
  if (String(window.location.pathname || "").startsWith("/plugins/")) return;
  const tagPage = isTagPath(window.location);
  const studioPage = !tagPage && isStudioPath(window.location);
  if (!isPerformerPath(window.location) && !studioPage && !tagPage) return;
  const performerId = tagPage
    ? tagIdFrom(window.location)
    : studioPage
      ? studioIdFrom(window.location)
      : performerIdFrom(window.location);
  if (!performerId) return;
  const entityType: EntityType = tagPage
    ? "tag"
    : studioPage
      ? "studio"
      : "performer";

  const nav = (document.querySelector(".performer-tabs .nav-tabs") ??
    document.querySelector(".performer-page .nav-tabs") ??
    document.querySelector(".studio-tabs .nav-tabs") ??
    document.querySelector(".tag-tabs .nav-tabs") ??
    document.querySelector(".main-content .nav-tabs") ??
    document.querySelector(".nav-tabs")) as WatchableNav | null;
  if (!nav) return;

  if (
    tabInjected &&
    tabPerformerId === performerId &&
    tabEntityType === entityType &&
    document.querySelector(".sdl-tab")
  ) {
    return;
  }
  // Only now is this page's type the session's type: the guard above compares
  // against the type the tab was injected for, and Stash's ids are per-table
  // (a performer 5 and a studio 5 are different entities).
  _state.entityType = entityType;

  document.querySelector(".sdl-tab")?.remove();
  const oldPane = document.querySelector(".sdl-tab-pane");
  if (oldPane) {
    unmountTabPane();
    oldPane.remove();
  }

  const tabItem = document.createElement("li");
  tabItem.className = "nav-item sdl-tab";
  const tabLink = document.createElement("a");
  tabLink.className = "nav-link sdl-nav-link";
  tabLink.href = discoverUrl(
    discoverPathBase(_state.entityType, _state.performerId),
    true
  );
  tabLink.setAttribute("role", "tab");
  // The page's own glyph, so the tab reads as the plugin's rather than as one
  // more native tab; the text and badge keep the native tab shape.
  const icon = iconSvg("faSatelliteDish");
  if (icon) {
    icon.classList.add("sdl-tab-icon");
    tabLink.appendChild(icon);
  }
  const label = document.createElement("span");
  label.textContent = t("tab.nav.discover");
  tabLink.appendChild(label);
  const badge = document.createElement("span");
  badge.className = "left-spacing badge badge-pill badge-secondary";
  badge.style.display = "none";
  tabLink.appendChild(badge);
  tabBadge = badge;
  tabLink.onclick = (event) => {
    event.preventDefault();
    event.stopPropagation();
    activateTab();
  };
  tabItem.appendChild(tabLink);
  nav.appendChild(tabItem);

  let tabContent = document.querySelector<HTMLElement>(".tab-content");
  if (!tabContent) {
    tabContent = (nav.closest(".performer-tabs") ??
      nav.parentElement) as HTMLElement | null;
  }

  const pane = document.createElement("div");
  pane.className = "tab-pane sdl-tab-pane";
  pane.style.display = "none";
  if (tabContent) tabContent.appendChild(pane);
  else nav.parentElement?.appendChild(pane);
  mountTabPane(pane);

  tabInjected = true;
  tabPerformerId = performerId;
  tabEntityType = entityType;
  _state.performerId = performerId;

  scheduleCountLoad(performerId);

  bindSortDropdownDismiss();

  // Native tab clicks: leave the plugin tab, and restore the recorded native
  // tab/pane when React skips the re-render.
  if (!nav._sdlWatchBound) {
    nav._sdlWatchBound = true;
    nav.addEventListener(
      "click",
      (event) => {
        const link = (event.target as Element | null)?.closest(".nav-link");
        if (!link || link.classList.contains("sdl-nav-link")) return;
        deactivateTab();
        if (link === previousLink) {
          link.classList.add("active");
          link.setAttribute("aria-selected", "true");
          previousPane?.classList.add("active", "show");
        }
        previousLink = null;
        previousPane = null;
      },
      true
    );
  }

  renderTabContent();

  // Opening the tab on a `?tab=discover` address: either it is still in the
  // live address, or it came from the deep link Stash redirected away from
  // (which is also where the page it named still lives — the redirect drops
  // the query, so the intent carries it).
  if (discoverTabRequested(window.location.search)) {
    activateTab();
  } else if (
    tabIntent &&
    tabIntent.id === performerId &&
    tabIntent.kind === _state.entityType
  ) {
    const wanted = tabIntent.page;
    _state.pageIncludeUpcoming = tabIntent.upcoming;
    _state.pageEndpoint = tabIntent.endpoint;
    _state.pageSceneState = tabIntent.sceneState;
    _state.criteria = tabIntent.criteria;
    tabIntent = null;
    if (wanted !== null) _state.pendingPage = wanted;
    activateTab();
  }
}

/**
 * Marks the current address as the Discover tab, or removes the marker.
 * Turning it off edits the live URL, so a native tab's own path survives — and
 * the page number goes with it, because Stash's own list reads the same `p`.
 */
function syncDiscoverUrl(on: boolean): void {
  if (on) {
    const base = discoverPathBase(_state.entityType, _state.performerId);
    if (!base) return;
    // A page the address asked for stays in the address until it is applied.
    const page = Math.max(_state.pendingPage ?? 1, _state.currentPage);
    // The page layer of the released filter rides along, as the toolbar wrote
    // it (config/released-preference).
    replaceUrlSilently(
      withCriteriaParams(
        withSceneStateParam(
          withEndpointParam(
            withUpcomingParam(
              discoverPageUrl(base, page),
              _state.pageIncludeUpcoming
            ),
            _state.pageEndpoint
          ),
          _state.pageSceneState
        ),
        _state.criteria
      )
    );
    return;
  }
  const url = new URL(window.location.href);
  url.searchParams.delete("tab");
  url.searchParams.delete("p");
  url.searchParams.delete("upcoming");
  url.searchParams.delete("endpoint");
  url.searchParams.delete("state");
  url.searchParams.delete("cached");
  replaceUrlSilently(url.pathname + url.search + url.hash);
}

export function activateTab(): void {
  const tabLink = document.querySelector(".sdl-nav-link");
  const pane = document.querySelector<HTMLElement>(".sdl-tab-pane");
  if (!tabLink || !pane) return;

  // Remember what React currently shows so a later click on the same native
  // tab can restore it verbatim.
  previousLink = document.querySelector(".nav-tabs .nav-link.active");
  if (previousLink === tabLink) previousLink = null;
  previousPane = document.querySelector(".tab-content .tab-pane.active");
  if (previousPane === pane) previousPane = null;

  document.querySelectorAll(".nav-tabs .nav-link.active").forEach((element) => {
    if (!element.classList.contains("sdl-nav-link")) {
      element.classList.remove("active");
      element.setAttribute("aria-selected", "false");
    }
  });
  document
    .querySelectorAll(".tab-content .tab-pane.active")
    .forEach((element) => {
      if (!element.classList.contains("sdl-tab-pane")) {
        element.classList.remove("active", "show");
      }
    });

  tabLink.classList.add("active");
  tabLink.setAttribute("aria-selected", "true");
  pane.classList.add("active", "show");
  pane.style.display = "";
  _state.tabActive = true;

  // The address may carry the released filter's page layer (a reload or a
  // deep link); read it only when the address still names the tab. Stash's
  // redirect drops the query, and that case arrives through the captured
  // intent instead (see tabIntent below).
  const liveSearch = String(window.location.search || "");
  if (discoverTabRequested(liveSearch)) {
    _state.pageIncludeUpcoming = includeUpcomingFromSearch(liveSearch);
    _state.pageEndpoint = endpointFromUrlSearch(liveSearch);
    _state.pageSceneState = sceneStateFromSearch(liveSearch);
  }

  // The address may name a page (`&p=5`): that is where this tab opens, once
  // the first read has said which pages are stored (see `applyPendingPage`).
  const wantedPage = pageFromSearch(String(window.location.search || ""));
  if (wantedPage !== null) _state.pendingPage = wantedPage;

  syncDiscoverUrl(true);

  // The pane's data may have landed while it was hidden (the tab reads its
  // count before it is opened), and a hidden grid is not sized: give the cards
  // their width now that the grid has one.
  setTimeout(() => {
    if (pane.isConnected && pane.style.display !== "none") layoutCardGrid();
  }, 0);

  // Load once per entity: error/empty panels carry their own retry, and
  // re-scanning on every tab click would repeat the same query.
  if (!_state.loadInitiated) {
    void loadMissingScenes();
  } else if (_state.pendingPage !== null) {
    void applyPendingPage();
  } else {
    // Coming back to the tab is the moment a new release would be noticed; a
    // page read is not what this costs (see `confirmTabHeadOnShow`).
    void confirmTabHeadOnShow();
  }
}

export function deactivateTab(): void {
  _state.tabActive = false;
  // The page layer belongs to the address this tab owns; leaving drops it
  // with the parameter (see syncDiscoverUrl).
  _state.pageIncludeUpcoming = null;
  _state.pageEndpoint = null;
  _state.pageSceneState = null;
  _state.pageCacheOnly = null;
  _state.cacheOnly = false;
  syncDiscoverUrl(false);
  const tabLink = document.querySelector(".sdl-nav-link");
  const pane = document.querySelector<HTMLElement>(".sdl-tab-pane");
  tabLink?.classList.remove("active");
  tabLink?.setAttribute("aria-selected", "false");
  if (pane) {
    pane.classList.remove("active", "show");
    pane.style.display = "none";
  }
}

/** Close an open sort dropdown (outside click / Escape), tab or discover page. */
function closeSortDropdowns(): void {
  document
    .querySelectorAll<HTMLElement>(
      ".sdl-tab-pane .sort-by-select.show, .sdl-dp-page .sort-by-select.show"
    )
    .forEach((group) => {
      group.classList.remove("show");
      group.querySelector(".dropdown-menu")?.classList.remove("show");
      group
        .querySelector(".dropdown-toggle")
        ?.setAttribute("aria-expanded", "false");
    });
}

let sortDismissBound = false;

function bindSortDropdownDismiss(): void {
  if (sortDismissBound) return;
  sortDismissBound = true;
  document.addEventListener("click", (event) => {
    const target = event.target as Element | null;
    if (
      target?.closest?.(
        ".sdl-tab-pane .sort-by-select, .sdl-dp-page .sort-by-select"
      )
    ) {
      return;
    }
    closeSortDropdowns();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeSortDropdowns();
  });
}
