/**
 * The dialog's sideways scrollers: the shared question and the gesture rule.
 *
 * The details row asks it to decide whether its arrows are needed; the body
 * swipe asks it to decide whether a gesture belongs to the row under the
 * finger or to the dialog's prev/next.
 */

/** Whether an element scrolls sideways past its visible width. */
export function hasHorizontalOverflow(element: Element): boolean {
  // The 2px tolerance absorbs fractional layout rounding.
  return element.scrollWidth > element.clientWidth + 2;
}

/**
 * Whether a touch that started on `target` belongs to a sideways scroller
 * between it and `stop` — the results table, a performer row. The body's scene
 * swipe leaves those gestures alone, or their last columns are unreachable on
 * a phone.
 */
export function startsInHorizontalScroller(
  target: Element | null,
  stop: Element
): boolean {
  for (let node = target; node && node !== stop; node = node.parentElement) {
    if (!hasHorizontalOverflow(node)) continue;
    const overflow = getComputedStyle(node).overflowX;
    if (overflow === "auto" || overflow === "scroll") return true;
  }
  return false;
}
