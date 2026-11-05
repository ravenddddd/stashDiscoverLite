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
import { loadMissingScenes } from "@/features/tab/data/paging";
import { sessionState as _state } from "@/features/tab/state/session";
import {
  discoverPathBase,
  discoverUrl,
  isPerformerPath,
  isStudioPath,
  matchDiscoverPath,
  performerIdFrom,
  replacePathSilently,
  studioIdFrom,
} from "@/features/tab/route";
import { unmountTabFooter } from "./footer";
import { unmountTabPanel } from "./panel";
import { renderTabContent } from "./render";
import { unmountTabCards } from "./scene-card";
import { unmountTabToolbar } from "./toolbar";

type WatchableNav = HTMLElement & { _sdrWatchBound?: boolean };

let tabInjected = false;
let tabPerformerId: string | null = null;
let previousLink: Element | null = null;
let previousPane: Element | null = null;

/**
 * A deep link to `/performers/<id>/discover` is redirected by Stash's router
 * before the page renders, so the original navigation URL has to be read
 * instead of the current location.
 */
let discoverPathIntent = (() => {
  try {
    const entries = performance.getEntriesByType?.("navigation") ?? [];
    const href = entries[0]?.name ?? location.href;
    return matchDiscoverPath(new URL(href).pathname);
  } catch {
    return null;
  }
})();

/** Called when navigation leaves the performer/studio pages. */
export function resetTabInjection(): void {
  tabInjected = false;
  tabPerformerId = null;
}

export function ensureTabInjected(): void {
  const studioPage = isStudioPath(window.location);
  if (!isPerformerPath(window.location) && !studioPage) return;
  const performerId = studioPage
    ? studioIdFrom(window.location)
    : performerIdFrom(window.location);
  if (!performerId) return;
  _state.entityType = studioPage ? "studio" : "performer";

  const nav = (document.querySelector(".performer-tabs .nav-tabs") ??
    document.querySelector(".performer-page .nav-tabs") ??
    document.querySelector(".studio-tabs .nav-tabs") ??
    document.querySelector(".main-content .nav-tabs") ??
    document.querySelector(".nav-tabs")) as WatchableNav | null;
  if (!nav) return;

  if (
    tabInjected &&
    tabPerformerId === performerId &&
    document.querySelector(".sdr-tab")
  ) {
    return;
  }

  document.querySelector(".sdr-tab")?.remove();
  const oldPane = document.querySelector(".sdr-tab-pane");
  if (oldPane) {
    unmountTabToolbar();
    unmountTabPanel();
    unmountTabCards();
    unmountTabFooter();
    oldPane.remove();
  }

  const tabItem = document.createElement("li");
  tabItem.className = "nav-item sdr-tab";
  const tabLink = document.createElement("a");
  tabLink.className = "nav-link sdr-nav-link";
  tabLink.href = discoverUrl(
    discoverPathBase(_state.entityType, _state.performerId),
    true
  );
  tabLink.setAttribute("role", "tab");
  tabLink.textContent = t("tab.nav.discover");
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
  pane.className = "tab-pane sdr-tab-pane";
  pane.style.display = "none";
  if (tabContent) tabContent.appendChild(pane);
  else nav.parentElement?.appendChild(pane);

  tabInjected = true;
  tabPerformerId = performerId;
  _state.performerId = performerId;

  bindSortDropdownDismiss();

  // Native tab clicks: leave the plugin tab, and restore the recorded native
  // tab/pane when React skips the re-render.
  if (!nav._sdrWatchBound) {
    nav._sdrWatchBound = true;
    nav.addEventListener(
      "click",
      (event) => {
        const link = (event.target as Element | null)?.closest(".nav-link");
        if (!link || link.classList.contains("sdr-nav-link")) return;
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

  // Reopen the tab and put the path back once Stash's redirect has settled.
  const intent = discoverPathIntent;
  if (
    intent &&
    String(intent.id) === String(performerId) &&
    intent.kind === (studioPage ? "studio" : "performer")
  ) {
    discoverPathIntent = null;
    const reassert = () => {
      if (_state.performerId !== performerId) return;
      if (!document.querySelector(".sdr-tab-pane.active")) activateTab();
      else syncDiscoverUrl(true);
    };
    setTimeout(reassert, 100);
    setTimeout(reassert, 500);
    setTimeout(reassert, 1500);
  }

  // The discover page's "open tab" button leaves a marker for this tab.
  try {
    if (sessionStorage.getItem("SDR:dp:openTab") === String(performerId)) {
      sessionStorage.removeItem("SDR:dp:openTab");
      setTimeout(activateTab, 60);
    }
  } catch {
    // No storage (private window): the marker simply does not exist.
  }
}

/** The address helpers live in route.ts; this is the one entity-aware caller. */
function syncDiscoverUrl(on: boolean): void {
  const base = discoverPathBase(_state.entityType, _state.performerId);
  if (base) replacePathSilently(discoverUrl(base, on));
}

export function activateTab(): void {
  const tabLink = document.querySelector(".sdr-nav-link");
  const pane = document.querySelector<HTMLElement>(".sdr-tab-pane");
  if (!tabLink || !pane) return;

  // Remember what React currently shows so a later click on the same native
  // tab can restore it verbatim.
  previousLink = document.querySelector(".nav-tabs .nav-link.active");
  if (previousLink === tabLink) previousLink = null;
  previousPane = document.querySelector(".tab-content .tab-pane.active");
  if (previousPane === pane) previousPane = null;

  document.querySelectorAll(".nav-tabs .nav-link.active").forEach((element) => {
    if (!element.classList.contains("sdr-nav-link")) {
      element.classList.remove("active");
      element.setAttribute("aria-selected", "false");
    }
  });
  document
    .querySelectorAll(".tab-content .tab-pane.active")
    .forEach((element) => {
      if (!element.classList.contains("sdr-tab-pane")) {
        element.classList.remove("active", "show");
      }
    });

  tabLink.classList.add("active");
  tabLink.setAttribute("aria-selected", "true");
  pane.classList.add("active", "show");
  pane.style.display = "";
  syncDiscoverUrl(true);

  // Load once per entity: error/empty panels carry their own retry, and
  // re-scanning on every tab click would repeat the same query.
  if (!_state.loading && !_state.loadInitiated) {
    void loadMissingScenes();
  }
}

export function deactivateTab(): void {
  syncDiscoverUrl(false);
  const tabLink = document.querySelector(".sdr-nav-link");
  const pane = document.querySelector<HTMLElement>(".sdr-tab-pane");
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
      ".sdr-tab-pane .sort-by-select.show, .sdr-dp-page .sort-by-select.show"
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
        ".sdr-tab-pane .sort-by-select, .sdr-dp-page .sort-by-select"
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
