/**
 * The state criterion's own wording, applied where Stash asks for it.
 *
 * Stash labels a custom-field chip with the raw key and the stored values
 * ("plugin.stashDiscoverLite.state (custom field) is subscribed"), and draws
 * that label from the criterion itself — `getLabel` for a single condition,
 * `getValueLabel` for each condition of a multi-condition criterion. Replacing
 * the text in the DOM works, but it changes the chip's *width* after Stash has
 * measured it: `FilterTags` sizes the row by measuring its tags in a layout
 * effect that runs on every render, so a chip that is long in the vdom and
 * short in the DOM makes the measurement and the rewrite disagree — the cutoff
 * flips, Stash re-renders the raw label, the rewrite shortens it again, and a
 * row that overflows never settles. Writing the words into the criterion
 * removes the disagreement: React renders them, the measurement sees them, and
 * nothing changes after it.
 *
 * Applied by the list patch, which sees every model the list renders, because
 * Stash decodes a fresh model from the URL on every filter change and the
 * patch rides on the criterion objects, not on the module.
 */
import { t, tn } from "@/lib/i18n";
import {
  type CustomFieldCondition,
  type FilterCriterion,
  isStateCondition,
} from "@/features/filter/state/model";

interface StateCriterionLike extends FilterCriterion {
  getLabel?: (...args: unknown[]) => string;
  getValueLabel?: (...args: unknown[]) => string;
  /** Set once this criterion's methods have been wrapped. */
  __sdlStateWords?: boolean;
}

/** What one condition reads as, in this plugin's words — or null if not ours. */
function conditionWords(condition: CustomFieldCondition): string | null {
  if (!isStateCondition(condition)) return null;

  const heading = t("sdl.filter.state");
  const values = (condition.value ?? [])
    .map((value) =>
      t(
        String(value) === "subscribed"
          ? "sub.state.subscribe"
          : "sub.state.ignore"
      )
    )
    .join(", ");

  if (condition.modifier === "NOT_NULL") {
    return `${heading} ${tn("criterion_modifier.not_null")}`;
  }
  if (condition.modifier === "IS_NULL") {
    return `${heading} ${tn("criterion_modifier.is_null")}`;
  }
  if (condition.modifier === "EQUALS") {
    return `${heading} ${tn("criterion_modifier.equals")} ${values}`;
  }
  if (condition.modifier === "NOT_EQUALS") {
    return `${heading} ${tn("criterion_modifier.not_equals")} ${values}`;
  }
  // A modifier this plugin does not write: leave the chip to Stash.
  return null;
}

/** Wraps the labels of every criterion that carries this field's conditions. */
export function patchStateCriteria(filter: {
  criteria?: FilterCriterion[];
}): void {
  for (const criterion of filter?.criteria ?? []) {
    const target = criterion as StateCriterionLike;
    if (target.__sdlStateWords) continue;
    // A criterion's value is not always a list: `rating100` holds
    // `{value: 100}`, `stash_id_endpoint` holds `{endpoint, stashID}`, and a
    // date one holds `{lower, upper}`. Only a list can hold this field's
    // conditions.
    if (!Array.isArray(target.value)) continue;
    if (!target.value.some((one) => isStateCondition(one))) continue;

    const label = target.getLabel;
    if (typeof label !== "function") continue;

    // Plain functions on the instance: Stash clones criteria with lodash's
    // cloneDeep, which copies own function properties by reference and keeps
    // the flag beside them, so a clone stays worded without being wrapped
    // twice. The originals are called through `this`, never captured, because
    // a clone's `this` is the clone.
    target.getLabel = function (this: StateCriterionLike, ...args: unknown[]) {
      const conditions = Array.isArray(this.value) ? this.value : [];
      if (conditions.length === 1) {
        const words = conditionWords(conditions[0] as CustomFieldCondition);
        if (words) return words;
      }
      return label.apply(this, args);
    };

    const valueLabel = target.getValueLabel;
    if (typeof valueLabel === "function") {
      target.getValueLabel = function (
        this: StateCriterionLike,
        ...args: unknown[]
      ) {
        const condition = args[1] as CustomFieldCondition | undefined;
        const words = condition ? conditionWords(condition) : null;
        return words ?? valueLabel.apply(this, args);
      };
    }

    target.__sdlStateWords = true;
  }
}
