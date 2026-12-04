/**
 * The item a card stands for, looked up by its element.
 *
 * The scene dialog and the lists meet at the card's DOM element: a click
 * hands the dialog the element it was opened from, and the dialog then asks
 * which item that card draws (and which list it belongs to). A WeakMap is
 * what carries that pairing — not a property written onto the element, which
 * would be invisible to the type system, copied by anything that clones the
 * node, and never cleaned up.
 */
export interface CardItemRef {
  endpoint?: string | null;
  scene: { id?: string | number; [key: string]: unknown };
  [key: string]: unknown;
}

const items = new WeakMap<Element, CardItemRef>();

/** Records the item a card element draws; called by the card host. */
export function setCardItem(element: Element, item: CardItemRef): void {
  items.set(element, item);
}

/** The item a card element draws, or null when it is not a card. */
export function cardItemOf(
  element: Element | null | undefined
): CardItemRef | null {
  return element ? (items.get(element) ?? null) : null;
}
