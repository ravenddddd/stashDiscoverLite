/**
 * The media-scraper chain, as the backend reads it from the rule files.
 *
 * The order is global: the first rule that answers provides a scene's shots or
 * trailer. Only shots carry a cache policy — `always` means the backend caches
 * them, `auto` means the page checks the host and decides. A trailer has no
 * policy: Stash's page cannot play an external video, so the backend always
 * downloads it.
 */
import { runPluginOp } from "./plugin-op";

export interface ScraperMedia {
  /** The host suffixes this media may live on. */
  hosts: string[];
}

export interface ScraperShots extends ScraperMedia {
  cache: "auto" | "always" | "";
  /** A stored source URL for the host check; empty when none was found. */
  sample: string;
}

export interface ScraperRule {
  id: string;
  name: string;
  order: number;
  /** Whether the reader has the rule in the chain; disabled rules are skipped. */
  enabled: boolean;
  shots?: ScraperShots;
  trailer?: ScraperMedia;
}

export interface BackendVerdict {
  /** Any HTTP answer counts; `false` means the connection never happened. */
  ok: boolean;
  status?: number;
  /** Why a failed connection failed, when the probe could say. */
  detail?: string;
}

export async function scraperRules(): Promise<ScraperRule[]> {
  const result = await runPluginOp<{ rules?: ScraperRule[] }>({
    mode: "store",
    op: "scrapers.list",
    payload: {},
  });
  return result?.rules ?? [];
}

/**
 * Reaches media hosts from the Stash host, one HEAD each.
 *
 * Without `hosts` every declared host is checked (the settings button); with
 * a list, only those the caller has no answer for.
 */
export async function scraperCheck(
  hosts?: string[]
): Promise<Record<string, BackendVerdict>> {
  const result = await runPluginOp<{
    hosts?: Record<string, BackendVerdict>;
  }>({
    mode: "store",
    op: "scrapers.check",
    payload: hosts ? { hosts } : {},
  });
  return result?.hosts ?? {};
}
