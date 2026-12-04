/**
 * The card lists on screen, as the scene dialog sees them, and the registry.
 *
 * A list registers the rows it draws while it is mounted. The dialog asks the
 * registry for the list a clicked row belongs to, walks that list's rows, and
 * at a page edge asks the same list to turn one — so a surface registers once
 * and answers both questions. A surface with no paging of its own (the
 * overview's carousel) registers its rows and leaves the turn out.
 *
 * The registry lives here rather than on the Discover page so the injected
 * tab can register the same way: whichever surface drew the cards answers,
 * and the dialog never has to know where it was opened.
 */
import { React } from "@/ui/react";

export interface ListPager {
  /** The rows this list draws, in order. */
  items(): readonly unknown[];
  /** Whether a neighbouring page exists in that direction. */
  canTurn?(delta: 1 | -1): boolean;
  /** Turn the page and hand back the row to open, or null at the end. */
  turn?(delta: 1 | -1): Promise<unknown | null>;
}

/** The card lists mounted right now. */
const pagers: ListPager[] = [];

/** Registers a list while it is mounted; the returned call unregisters it. */
export function registerListPager(pager: ListPager): () => void {
  pagers.push(pager);
  return () => {
    const at = pagers.indexOf(pager);
    if (at >= 0) pagers.splice(at, 1);
  };
}

/** The list holding `item`, or null when no mounted list does. */
export function pagerForList(item: unknown): ListPager | null {
  for (const pager of pagers) {
    if (pager.items().includes(item)) return pager;
  }
  return null;
}

/** Whether the list holding `item` has a neighbouring page. */
export function canTurnListPage(delta: 1 | -1, item: unknown): boolean {
  return pagerForList(item)?.canTurn?.(delta) === true;
}

/** Turn the page of the list holding `item`. */
export async function turnListPage(
  delta: 1 | -1,
  item: unknown
): Promise<unknown | null> {
  const pager = pagerForList(item);
  return pager?.turn ? pager.turn(delta) : null;
}

/**
 * Registers rows for a surface that has no page turns of its own.
 *
 * The array is read through a ref, so the registration (once) follows the
 * latest render's rows.
 */
export function useListItems(
  items: readonly unknown[] | null | undefined
): void {
  const ref = React.useRef(items);
  ref.current = items;
  React.useEffect(
    () => registerListPager({ items: () => ref.current ?? [] }),
    []
  );
}
