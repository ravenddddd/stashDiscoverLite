/**
 * The state criterion's filter chips, worded the way the rest of the plugin
 * words the field.
 *
 * Stash labels a custom-field tag with the raw key ("plugin.stashDiscoverLite
 * .state (custom field) is subscribed"). Everything else about the tag is
 * right — its ✗ removes the criterion, its click opens the filter — so only the
 * text is replaced, one tag per condition in the order Stash drew them.
 *
 * In the DOM rather than through a criterion override: Stash builds the tag row
 * before this plugin is mounted, in a component that owns the filter, so an
 * override attached during our render could not change the tag already built in
 * that pass. The section's layout effect runs after Stash has written the tag
 * and before the browser paints it, which is the one moment that can.
 */
import { t, tn } from "@/lib/i18n";
import { STATE_FIELD } from "./entity-state-api";
import type {
  CustomFieldCondition,
  ListFilterModel,
} from "./state-filter-model";
import { stateConditionsOf } from "./state-filter-model";

/** Every tag Stash draws, in the list's own row. */
const TAG_SELECTOR = ".filter-tags .tag-item";

/**
 * Set on a tag this plugin has worded, holding the wording it put there.
 *
 * The marker is what lets a later pass recognise the tag again: after the
 * rewrite its text no longer opens with the raw key. Holding the label rather
 * than being an empty flag is what makes it safe when React reuses a tag
 * element for another criterion — the text is rewritten and the attribute no
 * longer matches, so the tag is treated as whatever it now is.
 */
const TAG_MARK = "data-sdr-state";

/** What a value reads as: the same two words the buttons and marks use. */
export function stateValueLabel(value: unknown): string {
  return t(
    String(value) === "subscribed" ? "sub.state.subscribe" : "sub.state.ignore"
  );
}

/** One condition's chip, or null for a condition this plugin did not write. */
function conditionLabel(condition: CustomFieldCondition): string | null {
  const heading = t("state.heading");
  const values = (condition.value ?? []).map(stateValueLabel).join(", ");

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
  return null;
}

/**
 * What the chips for this field should say, in order — or null when the filter
 * holds a condition of this field that this plugin has no wording for, in which
 * case the whole row is left as Stash drew it.
 */
export function stateTagLabels(filter: ListFilterModel): string[] | null {
  const conditions = stateConditionsOf(filter);
  if (!conditions.length) return null;

  const labels: string[] = [];
  for (const condition of conditions) {
    const label = conditionLabel(condition);
    if (label === null) return null;
    labels.push(label);
  }
  return labels;
}

/** The text node Stash puts the label in: the tag's first child, ahead of the ✗. */
function tagText(tag: Element): CharacterData | null {
  const first = tag.firstChild;
  return first && first.nodeType === 3 ? (first as CharacterData) : null;
}

/**
 * Is this tag Stash's tag for the state criterion?
 *
 * Two ways to answer, and the second is not a fallback for an absent mark — it
 * is what a **reused** tag looks like. Stash re-renders its tag row in place,
 * so a tag this plugin worded a moment ago can be handed a new label: React
 * rewrites the text and leaves the mark behind, now holding the old wording.
 * Treating that as "not ours" left the chip raw until the next page load, which
 * is exactly the state this was chasing.
 *
 * Stash's format opens with the field name and a space; the trailing space
 * keeps the prefix from matching a longer field name.
 */
function isStateTag(tag: Element): boolean {
  const text = tagText(tag);
  if (!text) return false;

  const value = String(text.nodeValue ?? "").trim();
  const stamped = tag.getAttribute(TAG_MARK);
  if (stamped && stamped.trim() === value) return true;

  return value.toLowerCase().startsWith(STATE_FIELD.toLowerCase() + " ");
}

/** Re-words the state criterion's chips in the list's own filter-tag row. */
export function relabelStateTags(labels: string[]): void {
  const tags = document.querySelectorAll<HTMLElement>(TAG_SELECTOR);
  let index = 0;
  for (const tag of tags) {
    // The edit-filter dialog's row reports the dialog's working copy, which may
    // be ahead of the applied filter; it is not this row's business.
    if (tag.closest(".edit-filter-dialog")) continue;
    if (!isStateTag(tag)) continue;
    if (index >= labels.length) break;

    const text = tagText(tag);
    if (!text) continue;
    const label = labels[index] as string;
    text.nodeValue = label;
    tag.setAttribute(TAG_MARK, label);
    index += 1;
  }
}
