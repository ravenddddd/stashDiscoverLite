/**
 * A paginated list, as the scene dialog sees it, and the registry of them.
 *
 * The dialog can walk its sibling cards; when it reaches the edge of a page it
 * asks the list that owns them to turn one — the first card of the next page
 * or the last of the previous one. Each list registers one while it is
 * mounted (`ui/scene-list` builds it from the caller's `turn`), and `owns`
 * says whether a card belongs to it, because a page can mount more than one
 * (the performer page's two tabs).
 *
 * The registry lives here rather than on the Discover page so the injected
 * tab can register the same way: whichever surface drew the cards answers,
 * and the dialog never has to know where it was opened.
 */
export interface ListPager {
  /** Whether the card the dialog was opened from belongs to this list. */
  owns(anchor: Element | null): boolean;
  /** Whether a neighbouring page exists in that direction. */
  canTurn(delta: 1 | -1): boolean;
  /** Turn the page and hand back the card to open, or null at the end. */
  turn(delta: 1 | -1): Promise<Element | null>;
}

/** The paginated lists mounted right now. */
const pagers: ListPager[] = [];

/** Registers a list while it is mounted; the returned call unregisters it. */
export function registerListPager(pager: ListPager): () => void {
  pagers.push(pager);
  return () => {
    const at = pagers.indexOf(pager);
    if (at >= 0) pagers.splice(at, 1);
  };
}

/** Whether the list that owns `anchor` has a neighbouring page. */
export function canTurnListPage(
  delta: 1 | -1,
  anchor: Element | null
): boolean {
  const pager = pagers.find((entry) => entry.owns(anchor));
  return pager?.canTurn(delta) ?? false;
}

/** Turn the page of the list the dialog was opened from. */
export async function turnListPage(
  delta: 1 | -1,
  anchor: Element | null
): Promise<Element | null> {
  const pager = pagers.find((entry) => entry.owns(anchor));
  return pager ? pager.turn(delta) : null;
}
