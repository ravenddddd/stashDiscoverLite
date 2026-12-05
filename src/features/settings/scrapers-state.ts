/**
 * The two states the scraper table names, apart from its rendering.
 *
 * A row mixes three things that look alike but answer different questions:
 * what one check column is doing right now (`Check`), what route the media
 * actually takes (`Route`), and why a check failed. Keeping the first two as
 * small pure functions means the precedence rules live in one place instead
 * of being re-written in every ternary of the table.
 */
import type { HostVerdict } from "@/stores/scraper-network";

/** What one check column says: being asked now, or the last answer. */
export type Check = "checking" | "reachable" | "blocked" | "unchecked";

/**
 * Checking outranks the stored answer: during a run the old verdict is still
 * there, but the cell must say what it is doing now.
 */
export function checkState(busy: boolean, verdict?: HostVerdict): Check {
  if (busy) return "checking";
  if (!verdict) return "unchecked";
  return verdict.ok ? "reachable" : "blocked";
}

/** The route the chain actually takes, once the rules and answers meet. */
export type Route = "browser" | "cache" | "unavailable";

/**
 * The route a rule's media takes.
 *
 * An `auto` rule can load from the source; a cache-only rule, or the reader's
 * cache route, always goes through the backend. Forced-direct has no cache to
 * fall back to, so a blocked browser ends that route instead of handing over.
 * A host that has not been checked has no route to name: calling it direct
 * beside an unchecked column would be two answers that disagree.
 */
export function routeOf(opts: {
  auto: boolean;
  cacheRoute: boolean;
  directRoute: boolean;
  verdict?: HostVerdict;
  backendVerdict?: HostVerdict;
}): Route {
  const browserBlocked = opts.verdict !== undefined && !opts.verdict.ok;
  const viaCache =
    !opts.auto || opts.cacheRoute || (!opts.directRoute && browserBlocked);
  if (viaCache) {
    return opts.backendVerdict && !opts.backendVerdict.ok
      ? "unavailable"
      : "cache";
  }
  return opts.verdict?.ok ? "browser" : "unavailable";
}
