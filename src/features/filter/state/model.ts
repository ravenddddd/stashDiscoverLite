/**
 * The state field's place in Stash's own list filter.
 *
 * Stash keeps a list's filter in the URL as `c` parameters it encodes itself.
 * Rather than rebuild that encoding here, this module borrows Stash's live
 * filter model: clone it, replace this plugin's conditions inside its
 * custom-fields criterion, and ask the clone for its query parameters. The
 * format stays Stash's business, and the criteria this plugin does not own are
 * carried through untouched.
 *
 * **Include-only.** The field is a set of values to show: clicking one adds it,
 * clicking again takes it out, and an empty set is no filter. Only the EQUALS
 * condition is read and written; a presence question or an exclusion is a shape
 * earlier versions wrote, and is no longer understood.
 *
 * Nothing here touches the DOM or React: the section renders, this decides what
 * a click means.
 */
import type { HistoryLike } from "@/native/stash";
import {
  ModifierCriterionOption,
  MultiStringCriterion,
} from "@/native/models/list-filter/criteria/criterion";
import { CriterionModifier } from "@/native/models/list-filter/types";
import { STATE_FIELD, type EntityState } from "@/data/state-field";

/** One condition of Stash's custom-fields criterion. */
export interface CustomFieldCondition {
  field?: string;
  value?: string[];
  modifier?: string;
}

/** The criterion the conditions live in (Stash merges all custom fields into one). */
export interface FilterCriterion {
  criterionOption?: { type?: string };
  value?: CustomFieldCondition[];
}

/**
 * One entry of the filter's criterion options, which can mint a criterion.
 *
 * The return is left open on purpose: this plugin registers an option of its
 * own, whose criterion is a different shape from the one this module edits.
 */
export interface CriterionOption {
  type?: string;
  /** The dialog's card title, in Stash's catalog. */
  messageID?: string;
  makeCriterion(): unknown;
}

/** Stash's ListFilterModel, as far as this plugin needs one. */
export interface ListFilterModel {
  criteria?: FilterCriterion[];
  options?: { criterionOptions?: CriterionOption[] };
  clone(): ListFilterModel;
  makeQueryParameters(): string;
}

/**
 * The values being shown, in click order. Empty means no filter.
 *
 * This is the injected surfaces' own shape — Stash's live filter stores it as
 * custom-field conditions; the plugin's own lists use the native criterion.
 */
export type StateSelection = readonly string[];

export const EMPTY_SELECTION: StateSelection = [];

/** The values the field takes, in the order the section lists them. */
export const STATE_VALUES: EntityState[] = ["subscribed", "ignored"];

const CUSTOM_FIELDS_TYPE = "custom_fields";

/**
 * Is this condition about the state field?
 *
 * Case-insensitively, because a hand-typed criterion can carry the key in
 * another case and Stash will still match it; recognising only our spelling
 * would leave two conditions for one field.
 */
export function isStateCondition(condition: CustomFieldCondition): boolean {
  return (
    String(condition?.field ?? "")
      .trim()
      .toLowerCase() === STATE_FIELD.toLowerCase()
  );
}

/** The custom-fields criterion, wherever it is in a criterion array. */
function customFieldsCriterion(
  filter: ListFilterModel
): FilterCriterion | null {
  const criteria = filter?.criteria ?? [];
  for (const criterion of criteria) {
    if (criterion?.criterionOption?.type === CUSTOM_FIELDS_TYPE) {
      return criterion;
    }
  }
  return null;
}

/** What the filter currently says about the state field. */
export function readStateSelection(filter: ListFilterModel): StateSelection {
  const criterion = customFieldsCriterion(filter);
  // A criterion's value is not always a list — see patchStateCriteria — so a
  // malformed filter answers "no selection" rather than throwing.
  if (!Array.isArray(criterion?.value)) return EMPTY_SELECTION;

  const included: string[] = [];
  for (const condition of criterion.value) {
    if (!isStateCondition(condition)) continue;
    if (condition.modifier !== "EQUALS") continue;
    for (const value of condition.value ?? []) {
      const text = String(value);
      if (!included.includes(text)) included.push(text);
    }
  }
  return included;
}

/**
 * A value in the include-only selection the injected status surfaces edit.
 *
 * The sidebar section mounted into Stash's own lists and the edit-filters card
 * offer the two values with no presence or exclude rows: picking one shows it,
 * picking it again takes it out, and an empty set is no filter at all. The
 * plugin's own lists use the native multi-value criterion instead, whose empty
 * value list means the same thing.
 */
export function toggleStatusValue(
  selection: StateSelection,
  value: string
): StateSelection {
  return selection.includes(value)
    ? selection.filter((one) => one !== value)
    : selection.concat([value]);
}

/** Are these the same request? Compared as sets, so click order cannot matter. */
export function sameSelection(
  left: StateSelection,
  right: StateSelection
): boolean {
  return (
    left.length === right.length && left.every((one) => right.includes(one))
  );
}

/**
 * The query parameters for the filter with this selection applied, or null when
 * the list offers no custom-fields criterion to attach it to.
 *
 * Every condition for this field is replaced and the rest are kept, so a
 * filter someone built by hand for another field composes instead of being
 * discarded.
 */
export function stateFilterQuery(
  filter: ListFilterModel,
  selection: StateSelection
): string | null {
  if (!filter || typeof filter.clone !== "function") return null;

  const options = filter.options?.criterionOptions ?? [];
  const option = options.find((one) => one.type === CUSTOM_FIELDS_TYPE);
  if (!option) return null;

  const next = filter.clone();
  let criterion = customFieldsCriterion(next);
  const conditions = Array.isArray(criterion?.value) ? criterion.value : [];
  const kept = conditions.filter((condition) => !isStateCondition(condition));
  const ours: CustomFieldCondition[] = selection.length
    ? [
        {
          field: STATE_FIELD,
          modifier: "EQUALS",
          value: selection.slice(),
        },
      ]
    : [];
  const all = kept.concat(ours);

  if (!all.length) {
    // Nothing left to say: drop the criterion rather than leave an empty one,
    // which shows as a chip with no meaning.
    next.criteria = (next.criteria ?? []).filter((one) => one !== criterion);
  } else {
    if (!criterion) {
      criterion = option.makeCriterion() as FilterCriterion;
      next.criteria = (next.criteria ?? []).concat([criterion]);
    }
    criterion.value = all;
  }

  return next.makeQueryParameters();
}

/**
 * Reports a filter change the way Stash does: by replacing the URL.
 *
 * Stash's list hook re-reads the query string on every location change, so this
 * is the supported way in — and it makes the chips, the result count,
 * pagination and a bookmarkable URL follow along for free. `replace` rather
 * than `push`, matching Stash's own filter sections.
 */
export function applyStateSelection(
  filter: ListFilterModel,
  history: HistoryLike,
  selection: StateSelection
): void {
  const search = stateFilterQuery(filter, selection);
  if (search === null) return;
  history.replace({ ...history.location, search });
}

/**
 * The live filter model, from a component's rendered output.
 *
 * The sidebar's patch container is handed nothing but children, so the model —
 * which `FilteredPerformerList` and its siblings create — has to be found on a
 * descendant's props and published before the sidebar renders. Walking the
 * tree rather than following a fixed path, because the components in between
 * are Stash's and one of them being wrapped would otherwise leave the section
 * silently unbuilt.
 */
export function findListFilter(node: unknown): ListFilterModel | null {
  if (node === null || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findListFilter(child);
      if (found) return found;
    }
    return null;
  }

  const props = (node as { props?: { children?: unknown; filter?: unknown } })
    .props;
  if (!props) return null;
  if (Array.isArray(props.filter)) return null;
  const filter = props.filter as ListFilterModel | undefined;
  if (filter && Array.isArray(filter.criteria)) return filter;

  return findListFilter(props.children);
}

/**
 * The state field's criterion option: a native multi-value option criterion.
 *
 * The values are the two states, the modifier is EQUALS — the word the chip
 * reads, matching the injected field's "is" — and the editor is Stash's own
 * checkbox list. Include-only: an empty value list is no filter.
 */
export const StatusCriterionOption = new ModifierCriterionOption({
  type: "status",
  messageID: "sdl.filter.state",
  ownLabel: "sdl.filter.state",
  modifierOptions: [CriterionModifier.Equals],
  defaultModifier: CriterionModifier.Equals,
  options: [...STATE_VALUES],
  optionLabels: {
    subscribed: "sdl.subscription.subscribe",
    ignored: "sdl.subscription.ignore",
  },
  makeCriterion: (option) =>
    new MultiStringCriterion(option as ModifierCriterionOption),
});
