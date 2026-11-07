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
  performerIdFrom,
  studioIdFrom,
} from "./route";
import { sessionState } from "./state/session";
import { ensureTabInjected, resetTabInjection } from "./ui/inject";

let observerTimer: ReturnType<typeof setTimeout> | undefined;

/** Drop everything tied to the previous performer, so a new one starts clean. */
export function resetPerformerState(): void {
  sessionState.performerId = null;
  sessionState.entityType = "performer";
  sessionState.cachedMissing = [];
  sessionState.loadError = "";
  sessionState.viewState = "";
  sessionState.loadInitiated = false;
  sessionState.queryBoxes = [];
  sessionState.searchQuery = "";
}

export function onUrlChange(): void {
  if (!isPerformerPath(window.location) && !isStudioPath(window.location)) {
    resetTabInjection();
    resetPerformerState();
    return;
  }
  const id = isStudioPath(window.location)
    ? studioIdFrom(window.location)
    : performerIdFrom(window.location);
  if (id && id !== sessionState.performerId) {
    resetPerformerState();
    sessionState.performerId = id;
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
    if (!isPerformerPath(window.location) && !isStudioPath(window.location)) {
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
