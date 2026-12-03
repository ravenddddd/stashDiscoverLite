/**
 * Watching Stash's address and DOM for the Discover tab.
 *
 * Stash is a React SPA whose router does not know about the plugin's tab, so
 * the plugin has to notice navigation itself: a MutationObserver covers the
 * tab bar re-rendering for reasons other than the URL, and the history methods
 * plus `popstate` cover client-side navigation. Each navigation drops the
 * previous entity's state so a new performer never starts with the last one's
 * boxes or search text.
 */
import {
  isPerformerPath,
  isStudioPath,
  isTagPath,
  performerIdFrom,
  studioIdFrom,
  tagIdFrom,
} from "./route";
import { invalidateTabLoads } from "./controller";
import { type EntityType, sessionState } from "./state/session";
import { ensureTabInjected, resetTabInjection } from "./ui/inject";

let observerTimer: ReturnType<typeof setTimeout> | undefined;

/** True on a page the tab can live on: a performer, a studio or a tag. */
function isEntityPage(): boolean {
  return (
    isPerformerPath(window.location) ||
    isStudioPath(window.location) ||
    isTagPath(window.location)
  );
}

function entityIdNow(): string | null {
  if (isTagPath(window.location)) return tagIdFrom(window.location);
  return isStudioPath(window.location)
    ? studioIdFrom(window.location)
    : performerIdFrom(window.location);
}

function entityTypeNow(): EntityType {
  if (isTagPath(window.location)) return "tag";
  if (isStudioPath(window.location)) return "studio";
  return "performer";
}

/** Drop everything tied to the previous performer, so a new one starts clean. */
export function resetPerformerState(): void {
  // A read for the old entity may still be in flight; its answer is not this
  // entity's to write.
  invalidateTabLoads();
  sessionState.performerId = null;
  sessionState.entityType = "performer";
  sessionState.cachedMissing = [];
  sessionState.loadError = "";
  sessionState.viewState = "";
  sessionState.loadInitiated = false;
  sessionState.queryBoxes = [];
  sessionState.searchQuery = "";
  sessionState.pendingPage = null;
  sessionState.tabActive = false;
  // The counts are the previous entity's until this one's read answers; a tab
  // that paints them would show the old number on the new page (the badge and
  // the index both read them).
  sessionState.tabTotal = 0;
  sessionState.tabOwned = 0;
  sessionState.tabOwnedKnown = false;
  sessionState.tabOwnedFailed = false;
  sessionState.tabCeiling = null;
  sessionState.tabStoredWhole = false;
  sessionState.tabStored = 0;
  sessionState.tabReach = null;
  sessionState.tabReleasedTotal = null;
  sessionState.tabFetchedAt = 0;
  sessionState.pageLoading = false;
}

export function onUrlChange(): void {
  if (!isEntityPage()) {
    resetTabInjection();
    resetPerformerState();
    return;
  }
  const id = entityIdNow();
  const type = entityTypeNow();
  // Stash's ids are per-table: /performers/5 and /studios/5 are different
  // entities with the same string. The type is part of the identity, or a
  // cross-type jump reuses the previous entity's read state and never loads.
  if (
    id &&
    (id !== sessionState.performerId || type !== sessionState.entityType)
  ) {
    resetPerformerState();
    sessionState.performerId = id;
    sessionState.entityType = type;
    resetTabInjection();
  }
  // The tab bar is often mounted a beat after the address changes.
  setTimeout(ensureTabInjected, 300);
  setTimeout(ensureTabInjected, 800);
}

export function setupObservers(): void {
  const target =
    document.querySelector(".main-content") ??
    document.querySelector("#root") ??
    document.body;
  const observer = new MutationObserver(() => {
    if (!isEntityPage()) {
      resetTabInjection();
      return;
    }
    clearTimeout(observerTimer);
    observerTimer = setTimeout(ensureTabInjected, 200);
  });
  observer.observe(target, { childList: true, subtree: true });

  // React Router navigates through history.pushState/replaceState; patching
  // both catches every in-app move, and `popstate` the back/forward ones.
  const originalPush = history.pushState;
  const originalReplace = history.replaceState;
  history.pushState = function (this: History, ...args) {
    originalPush.apply(this, args as Parameters<History["pushState"]>);
    onUrlChange();
  } as History["pushState"];
  history.replaceState = function (this: History, ...args) {
    originalReplace.apply(this, args as Parameters<History["replaceState"]>);
    onUrlChange();
  } as History["replaceState"];
  window.addEventListener("popstate", onUrlChange);
}
