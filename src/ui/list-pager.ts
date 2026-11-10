/**
 * A paginated list, as the scene dialog sees it.
 *
 * The dialog can walk its sibling cards; when it reaches the edge of a page it
 * asks the list that owns them to turn one — the first card of the next page
 * or the last of the previous one. Each list registers one while it is
 * mounted (`ui/scene-list` builds it from the caller's `turn`), and `owns`
 * says whether a card belongs to it, because a page can mount more than one
 * (the performer page's two tabs).
 */
export interface ListPager {
  /** Whether the card the dialog was opened from belongs to this list. */
  owns(anchor: Element | null): boolean;
  /** Whether a neighbouring page exists in that direction. */
  canTurn(delta: 1 | -1): boolean;
  /** Turn the page and hand back the card to open, or null at the end. */
  turn(delta: 1 | -1): Promise<Element | null>;
}
