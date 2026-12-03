/**
 * Whether the lists include scenes that are not released yet.
 *
 * Two layers, highest first:
 *   page    — the list's own choice (the `released` criterion): this page only
 *   default — the `includeUpcoming` plugin setting, the saved answer
 *
 * The page layer lives in the address as a criterion, as Stash's own list
 * filters do: a reload, a link or the back button reproduces the same list,
 * and leaving the page forgets the choice.
 */
import { settingFlag } from "@/config/plugin-settings";

/** The default layer: the `includeUpcoming` setting, however it was stored. */
export function defaultIncludeUpcoming(
  settings: Record<string, unknown> | null | undefined
): boolean {
  return settingFlag(settings?.includeUpcoming);
}

/**
 * The value a page uses: its own page-layer value (null when the page has
 * not made one), else the setting.
 */
export function effectiveIncludeUpcoming(
  pageValue: boolean | null,
  settings: Record<string, unknown> | null | undefined
): boolean {
  return pageValue !== null ? pageValue : defaultIncludeUpcoming(settings);
}
