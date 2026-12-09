/**
 * The media-scraper chain's vocabulary: the kinds, scopes and routes, and the
 * host questions the chain section asks of them.
 */
import type { ScraperRule } from "@/api/scrapers";
import { settingEnum } from "@/config/settings-registry";
import { hostnameOf } from "@/stores/scraper-network";

export const KINDS = ["shots", "trailer"] as const;
export type Kind = (typeof KINDS)[number];
const SCOPES = ["all", "shots", "trailers", "off"] as const;
export type Scope = (typeof SCOPES)[number];
const ROUTES = ["prefer-direct", "prefer-cache", "direct", "cache"] as const;
export type ShotsRoute = (typeof ROUTES)[number];

export function mediaScopeOf(settings: Record<string, unknown>): Scope {
  return settingEnum(settings, "mediaScope") as Scope;
}

export function shotsRouteOf(settings: Record<string, unknown>): ShotsRoute {
  return settingEnum(settings, "shotsRoute") as ShotsRoute;
}

/** Whether a media kind runs under the scope. */
export function kindOn(scope: Scope, kind: Kind): boolean {
  return scope === "all" || scope === (kind === "shots" ? "shots" : "trailers");
}

export interface Target {
  host: string;
  sample: string;
}

/**
 * The auto shot hosts this browser must reach, one entry per host.
 *
 * Trailers are not here: their media cannot be loaded or fetched under
 * Stash's CSP, so they are always backend-cached. An auto gallery without a
 * stored still has nothing stable to probe; its host stays unchecked and the
 * modal's first real image settles it.
 */
export function targetsFor(rules: ScraperRule[]): Target[] {
  const seen = new Map<string, Target>();
  for (const rule of rules) {
    const media = rule.shots;
    if (media?.cache !== "auto" || !media.sample) continue;
    const host = hostnameOf(media.sample);
    if (!host || seen.has(host)) continue;
    seen.set(host, { host, sample: media.sample });
  }
  return [...seen.values()];
}

/** The enabled media's hosts, deduplicated, in rule order. */
export function declaredHosts(rules: ScraperRule[], scope: Scope): string[] {
  const seen = new Set<string>();
  for (const rule of rules) {
    for (const kind of KINDS) {
      if (!kindOn(scope, kind)) continue;
      for (const host of rule[kind]?.hosts ?? []) {
        const value = String(host).replace(/^\./, "");
        if (value) seen.add(value);
      }
    }
  }
  return [...seen];
}
