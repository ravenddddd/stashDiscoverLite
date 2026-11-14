/**
 * The criterion with one selected id taken out.
 *
 * The sidebar used to drop the whole criterion when a reader unselected one of
 * several entities — the reported bug. This is that rule on its own, with no
 * React around it, so it can be pinned by a test; whether the criterion
 * survives is the caller's question (`isValid`), exactly as native splits it.
 */
import type { ObjectsCriterion } from "@/native/filter/criterion";

export function withoutSelection(
  criterion: ObjectsCriterion,
  id: string,
  exclude: boolean
): ObjectsCriterion {
  const next = criterion.clone() as ObjectsCriterion;
  if (exclude) {
    next.value.excluded = (next.value.excluded ?? []).filter(
      (entry) => entry.id !== id
    );
  } else {
    next.value.items = next.value.items.filter((entry) => entry.id !== id);
  }
  return next;
}
