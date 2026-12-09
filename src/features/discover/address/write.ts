/**
 * Writing the page's address.
 *
 * The route shell hands the page its router once it mounts; older Stash builds
 * expose none, and the window's history is the writer instead. Both paths live
 * here so the shell and the page actions cannot disagree about which one owns
 * the location.
 */
import { appUrl } from "@/lib/url";

/** The host router's history, handed in by the route shell. */
export interface PageHistory {
  push(path: string): void;
  replace?(path: string): void;
}

let router: PageHistory | null = null;

/** Installs (or clears) the host router; the route shell owns the lifetime. */
export function setPageRouter(history: PageHistory | null): void {
  router = history;
}

/** Where the window currently is, as the path and query the router uses. */
function here(): string {
  return window.location.pathname + window.location.search;
}

/**
 * Writes the address without a history entry.
 *
 * The filters and the page number are the state of the list on screen, not
 * steps a reader walks back through; the view itself is the step (that one is
 * pushed). A blocked write still applies the change on screen.
 */
export function replaceAddress(target: string): void {
  try {
    if (router?.replace) {
      router.replace(target);
      return;
    }
    const absolute = appUrl(target);
    const next = new URL(absolute);
    if (here() !== next.pathname + next.search) {
      window.history.replaceState({}, "", absolute);
    }
  } catch {
    /* a blocked history write still applies the choice on screen */
  }
}

/**
 * Pushes a view's address: switching view is a step a reader walks back
 * through. A blocked write still switches the view on screen.
 */
export function pushViewAddress(target: string): void {
  try {
    if (router) {
      router.push(target);
      return;
    }
    const absolute = appUrl(target);
    const next = new URL(absolute);
    if (here() !== next.pathname + next.search) {
      window.history.pushState({}, "", absolute);
    }
  } catch {
    /* a blocked history write still switches the view on screen */
  }
}
