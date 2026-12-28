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
import {
  applyPendingPage,
  confirmTabHeadOnShow,
  loadMissingScenes,
} from "@/features/discover-tab/controller";
import {
  type EntityType,
  sessionState,
  useTabStore,
} from "@/features/discover-tab/state/session";
import { missingTotal, tabPages } from "@/features/discover-tab/data/sources";

import { withEndpointParam } from "@/features/discover-tab/route";
import {
  seedSceneCriteriaFromSession,
  syncSceneStateFromCriteria,
} from "@/features/discover-tab/controller";
import { criteriaFromSearch, withCriteriaParams } from "@/features/filter/host";
import {
  discoverPageUrl,
  discoverPathBase,
  discoverTabRequested,
  discoverUrl,
  entityAt,
  replaceUrlSilently,
} from "@/features/discover-tab/route";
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

const countFormat = new Intl.NumberFormat();

function paintTabCount(total: number): void {
  const badge = tabBadge;
  if (!badge) return;
  // Bootstrap's `.badge` sets a display of its own, which beats the `hidden`
  // attribute's user-agent rule; hide it inline.
  badge.style.display = total > 0 ? "" : "none";
  if (!(total > 0)) return;
  badge.textContent = countFormat.format(total);
  badge.setAttribute("data-value", String(total));
}

// The badge follows the footer's total: the same state the pane draws from.
useTabStore.subscribe(() => paintTabCount(missingTotal()));

/**
 * Reads the tab's data once the page has settled, so the badge carries its
 * count before the reader opens the tab (Stash's own tabs show theirs from
 * the entity query). It is the same read the tab does when opened, moved a
 * moment earlier; opening the tab in the meantime cancels it by marking the
 * load started.
 */
function scheduleCountLoad(performerId: string): void {
  if (countTimer) clearTimeout(countTimer);
  if (sessionState.loadInitiated) return;
  countTimer = setTimeout(() => {
    countTimer = null;
    if (sessionState.performerId !== performerId || sessionState.loadInitiated)
      return;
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
  /** The source the address named, if it named one. */
  endpoint: string | null;
  /**
   * The list's whole filter, as the address `c` values: the dialog's criteria
   * plus the release window, the scene state and the cache scope. The
   * redirect drops the query, so without these a shared filtered link opens
   * unfiltered.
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
    const entity = entityAt(url);
    if (!entity) return null;
    return {
      kind: entity.type,
      id: entity.id,
      page: pageFromSearch(url.search),
      endpoint: endpointFromUrlSearch(url.search),
      criteria: criteriaFromSearch(url.search),
    };
  } catch {
    return null;
  }
}

let tabIntent: TabIntent | null = captureTabIntent();

/** Records a deep link seen while the SPA is already running. */
export function rememberTabIntent(rawHref?: string): void {
  tabIntent = captureTabIntent(rawHref ?? window.location.href) ?? tabIntent;
}

/** Called when navigation leaves the performer/studio pages. */
export function resetTabInjection(): void {
  tabInjected = false;
  tabPerformerId = null;
  tabEntityType = null;
  // Page-layer values: the next entity's tab starts from the defaults. The
  // toolbar's source switch is page state too (the address carries it), and
  // the criteria are the list's whole filter.
  sessionState.pageEndpoint = null;
  sessionState.criteria = [];
  sessionState.sceneState = "normal";
  sessionState.sceneStateFrozen = false;
  sessionState.releasedOnly = true;
  sessionState.releasedFrozen = false;
  // The cache-only switch is page-layer too, through the criteria.
  sessionState.includeOwned = false;
  sessionState.ownedFrozen = false;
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
  const entity = entityAt(window.location);
  if (!entity) return;
  const performerId = entity.id;
  const entityType: EntityType = entity.type;

  const nav = (document.querySelector(".performer-tabs .nav-tabs") ??
    document.querySelector(".performer-page .nav-tabs") ??
    document.querySelector(".studio-tabs .nav-tabs") ??
    document.querySelector(".tag-tabs .nav-tabs") ??
    document.querySelector(".main-content .nav-tabs") ??
    document.querySelector(".nav-tabs")) as WatchableNav | null;
  if (!nav) return;

  const nodes = tabNodes();
  if (
    tabInjected &&
    tabPerformerId === performerId &&
    tabEntityType === entityType &&
    nodes
  ) {
    // Stash re-rendered its own tabs and made a native one active after we
    // injected; keep ours active while the reader still asked for it. A tab
    // that was already open is only restored, so a passive DOM pass does not
    // repeat its reads or URL writes.
    if (!nodesActive(nodes) && wantsDiscoverTab()) {
      if (sessionState.tabActive) restoreTab(nodes);
      else activateTab();
    }
    return;
  }
  // Only now is this page's type the session's type: the guard above compares
  // against the type the tab was injected for, and Stash's ids are per-table
  // (a performer 5 and a studio 5 are different entities).
  sessionState.entityType = entityType;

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
    discoverPathBase(sessionState.entityType, sessionState.performerId),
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
  label.textContent = t("sdl.general.discover");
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
  sessionState.performerId = performerId;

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

  // Opening the tab on a `?tab=discover` address: either it is still in the
  // live address, or it came from the deep link Stash redirected away from
  // (which is also where the page it named still lives — the redirect drops
  // the query, so the intent carries it).
  if (discoverTabRequested(window.location.search)) {
    activateTab();
  } else if (
    tabIntent &&
    tabIntent.id === performerId &&
    tabIntent.kind === sessionState.entityType
  ) {
    const wanted = tabIntent.page;
    sessionState.pageEndpoint = tabIntent.endpoint;
    sessionState.criteria = tabIntent.criteria;
    // The display scalars are read back off the captured filter before the
    // seeder runs: activation fills only what the intent does not name, so a
    // shared window/state/cache survives instead of being reset to defaults.
    syncSceneStateFromCriteria();
    tabIntent = null;
    if (wanted !== null) tabPages.requestPage(wanted);
    activateTab();
  } else if (sessionState.tabActive) {
    const nodes = tabNodes();
    if (nodes) restoreTab(nodes);
  }
}

/**
 * Marks the current address as the Discover tab, or removes the marker.
 * Turning it off edits the live URL, so a native tab's own path survives — and
 * the page number goes with it, because Stash's own list reads the same `p`.
 */
function syncDiscoverUrl(on: boolean): void {
  if (on) {
    const base = discoverPathBase(
      sessionState.entityType,
      sessionState.performerId
    );
    if (!base) return;
    // A page the address asked for stays in the address until it is applied.
    const page = Math.max(
      tabPages.requestedPage() ?? 1,
      sessionState.currentPage
    );
    // The list's criteria (the dialog's, the window, the state and the cache
    // scope) ride along in the address.
    replaceUrlSilently(
      withCriteriaParams(
        withEndpointParam(
          discoverPageUrl(base, page),
          sessionState.pageEndpoint
        ),
        sessionState.criteria
      )
    );
    return;
  }
  const url = new URL(window.location.href);
  url.searchParams.delete("tab");
  url.searchParams.delete("p");
  url.searchParams.delete("endpoint");
  // The criteria are the tab's page layer whole (the dialog's, the window,
  // the state and the cache scope): leaving drops them with the marker.
  url.searchParams.delete("c");
  replaceUrlSilently(url.pathname + url.search + url.hash);
}

interface TabNodes {
  link: HTMLElement;
  pane: HTMLElement;
}

function tabNodes(): TabNodes | null {
  const link = document.querySelector<HTMLElement>(".sdl-nav-link");
  const pane = document.querySelector<HTMLElement>(".sdl-tab-pane");
  return link && pane ? { link, pane } : null;
}

function nodesActive(nodes: TabNodes): boolean {
  return (
    nodes.link.classList.contains("active") &&
    nodes.pane.classList.contains("active")
  );
}

function wantsDiscoverTab(): boolean {
  return discoverTabRequested(window.location.search) || sessionState.tabActive;
}

/** Mirrors an injected tab's active classes onto Stash's own DOM. */
function showTab(nodes: TabNodes): void {
  // Remember what React currently shows so a later click on the same native
  // tab can restore it verbatim.
  previousLink = document.querySelector(".nav-tabs .nav-link.active");
  if (previousLink === nodes.link) previousLink = null;
  previousPane = document.querySelector(".tab-content .tab-pane.active");
  if (previousPane === nodes.pane) previousPane = null;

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

  nodes.link.classList.add("active");
  nodes.link.setAttribute("aria-selected", "true");
  nodes.pane.classList.add("active", "show");
  nodes.pane.style.display = "";
  sessionState.tabActive = true;
}

/** Re-applies the active classes after Stash re-rendered over them. */
function restoreTab(nodes: TabNodes): void {
  showTab(nodes);
  syncDiscoverUrl(true);
}

export function activateTab(): void {
  const nodes = tabNodes();
  if (!nodes) return;
  showTab(nodes);

  // The address may carry the list's criteria (a reload or a deep link);
  // read them only when the address still names the tab. Stash's redirect
  // drops the query, and that case arrives through the captured intent
  // instead (see tabIntent below).
  const liveSearch = String(window.location.search || "");
  if (discoverTabRequested(liveSearch)) {
    sessionState.pageEndpoint = endpointFromUrlSearch(liveSearch);
    sessionState.criteria = criteriaFromSearch(liveSearch);
    syncSceneStateFromCriteria();
  }

  // The window, the state and the cache scope ride in the address from the
  // moment the tab opens, so a reload or a shared link opens the same list.
  seedSceneCriteriaFromSession();
  // The address may name a page (`&p=5`): that is where this tab opens, once
  // the first read has said which pages are stored (see `applyPendingPage`).
  const wantedPage = pageFromSearch(String(window.location.search || ""));
  if (wantedPage !== null) tabPages.requestPage(wantedPage);

  syncDiscoverUrl(true);

  // Load once per entity: error/empty panels carry their own retry, and
  // re-scanning on every tab click would repeat the same query.
  if (!sessionState.loadInitiated) {
    void loadMissingScenes();
  } else if (tabPages.requestedPage() !== null) {
    void applyPendingPage();
  } else {
    // Coming back to the tab is the moment a new release would be noticed; a
    // page read is not what this costs (see `confirmTabHeadOnShow`).
    void confirmTabHeadOnShow();
  }
}

export function deactivateTab(): void {
  sessionState.tabActive = false;
  // The page layer belongs to the address this tab owns; leaving drops it
  // with the parameter (see syncDiscoverUrl).
  sessionState.pageEndpoint = null;
  syncDiscoverUrl(false);
  const nodes = tabNodes();
  if (!nodes) return;
  nodes.link.classList.remove("active");
  nodes.link.setAttribute("aria-selected", "false");
  nodes.pane.classList.remove("active", "show");
  nodes.pane.style.display = "none";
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
