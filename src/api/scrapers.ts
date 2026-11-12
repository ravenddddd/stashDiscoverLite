/**
 * The media-scraper chain, as the backend reads it from the rule files.
 *
 * The order is global: the first rule that answers provides a scene's shots or
 * trailer. `cache` says how its media is reached — `always` means the backend
 * caches it, `auto` means the page checks the host and decides.
 */
import { runPluginOp } from "./plugin-op";

export interface ScraperMedia {
  cache: "auto" | "always" | "";
  /** The host suffixes this media may live on. */
  hosts: string[];
  /** A stored source URL for the host check; empty when none was found. */
  sample: string;
}

export interface ScraperRule {
  id: string;
  name: string;
  order: number;
  shots?: ScraperMedia;
  trailer?: ScraperMedia;
}

export async function scraperRules(): Promise<ScraperRule[]> {
  const result = await runPluginOp<{ rules?: ScraperRule[] }>({
    mode: "store",
    op: "scrapers.list",
    payload: {},
  });
  return result?.rules ?? [];
}
