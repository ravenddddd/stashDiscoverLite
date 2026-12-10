/**
 * The reader's scraper chain: rule order and the disabled ids.
 *
 * The order decides which rule answers first for each media; a disabled rule
 * is not tried at all. This is server-side configuration — the backend reads
 * the same value before matching — so it lives in the plugin settings, not in
 * this browser.
 */
import { moveItem } from "@/lib/lists";
import { writePluginSetting } from "./plugin-settings";

interface ChainState {
  order: string[];
  disabled: string[];
}

const SCRAPER_CHAIN_KEY = "scraperChain";

/** Moves one entry, keeping the rest in order. */
export function moveRule<T extends { id: string }>(
  rules: readonly T[],
  from: number,
  to: number
): T[] {
  return moveItem(rules, from, to);
}

/** Saves the order and the disabled ids as one setting. */
export async function saveChain(state: ChainState): Promise<void> {
  await writePluginSetting(SCRAPER_CHAIN_KEY, JSON.stringify(state));
}
