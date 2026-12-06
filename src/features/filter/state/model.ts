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
 * **A valued field, the way Stash's own are.** (Any) and (None) are the
 * presence questions NOT_NULL and IS_NULL; a value can be included (EQUALS) or
 * excluded (NOT_EQUALS), and the two compose because conditions are ANDed. That
 * is the same vocabulary the sidebar's own sections use, so the wording is
 * familiar and the filter chips read correctly.
 *
 * Nothing here touches the DOM or React: the section renders, this decides what
 * a click means.
 */
import type { HistoryLike } from "@/native/stash";
import {
  Criterion,
  CriterionOption as NativeCriterionOption,
  type Intl as CriterionIntl,
} from "@/native/filter/criterion";
import { STATE_FIELD, type EntityState } from "@/data/state-field";
import { stateSelectionLabel } from "./tags";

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

/** What the section is asking for, in Stash's terms. */
export interface StateSelection {
  modifier: "" | "any" | "none";
  included: string[];
  excluded: string[];
}

export const EMPTY_SELECTION: StateSelection = {
  modifier: "",
  included: [],
  excluded: [],
};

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
  const selection: StateSelection = {
    modifier: "",
    included: [],
    excluded: [],
  };
  const criterion = customFieldsCriterion(filter);
  // A criterion's value is not always a list — see patchStateCriteria — so a
  // malformed filter answers "no selection" rather than throwing.
  if (!Array.isArray(criterion?.value)) return selection;

  for (const condition of criterion.value) {
    if (!isStateCondition(condition)) continue;
    if (condition.modifier === "NOT_NULL") selection.modifier = "any";
    else if (condition.modifier === "IS_NULL") selection.modifier = "none";
    else if (condition.modifier === "EQUALS") {
      selection.included = (condition.value ?? []).map(String);
    } else if (condition.modifier === "NOT_EQUALS") {
      selection.excluded = (condition.value ?? []).map(String);
    }
  }
  return selection;
}

/** Add a value to the include side, or take it out again. */
export function toggleIncluded(
  selection: StateSelection,
  value: string
): StateSelection {
  const already = selection.included.includes(value);
  return {
    // Picking a value is a statement about values, so a modifier is no longer
    // being asked for.
    modifier: "",
    included: already
      ? selection.included.filter((one) => one !== value)
      : selection.included.concat([value]),
    // A value cannot be both included and excluded: the two conditions would
    // contradict each other and match nothing.
    excluded: selection.excluded.filter((one) => one !== value),
  };
}

/** The same, on the exclude side. */
export function toggleExcluded(
  selection: StateSelection,
  value: string
): StateSelection {
  const already = selection.excluded.includes(value);
  return {
    modifier: "",
    excluded: already
      ? selection.excluded.filter((one) => one !== value)
      : selection.excluded.concat([value]),
    included: selection.included.filter((one) => one !== value),
  };
}

/** (Any) or (None): a presence question, which clears the value lists. */
export function withModifier(
  // The selection is not read on purpose: a modifier is a statement that no
  // particular value is being asked for, so it replaces the lists.
  _selection: StateSelection,
  modifier: "any" | "none"
): StateSelection {
  return { modifier, included: [], excluded: [] };
}

/** Taking the modifier row back leaves the field unasked for. */
export function withoutModifier(selection: StateSelection): StateSelection {
  return {
    modifier: "",
    included: selection.included,
    excluded: selection.excluded,
  };
}

/** Are these the same request? Compared as sets, so click order cannot matter. */
export function sameSelection(
  left: StateSelection,
  right: StateSelection
): boolean {
  if (left.modifier !== right.modifier) return false;
  const same = (a: string[], b: string[]): boolean =>
    a.length === b.length && a.every((one) => b.includes(one));
  return (
    same(left.included, right.included) && same(left.excluded, right.excluded)
  );
}

/** The conditions the selection turns into. */
function selectionConditions(
  selection: StateSelection
): CustomFieldCondition[] {
  if (selection.modifier === "any") {
    return [{ field: STATE_FIELD, modifier: "NOT_NULL" }];
  }
  if (selection.modifier === "none") {
    return [{ field: STATE_FIELD, modifier: "IS_NULL" }];
  }

  const conditions: CustomFieldCondition[] = [];
  if (selection.included.length) {
    conditions.push({
      field: STATE_FIELD,
      modifier: "EQUALS",
      value: selection.included.slice(),
    });
  }
  if (selection.excluded.length) {
    conditions.push({
      field: STATE_FIELD,
      modifier: "NOT_EQUALS",
      value: selection.excluded.slice(),
    });
  }
  return conditions;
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
  const all = kept.concat(selectionConditions(selection));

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
 * The state field as a criterion, with the same selection the injected filter
 * writes into native Stash: a presence question ((Any)/(None)) or values to
 * include and exclude, anded together. The chip and the card's rows are the
 * injected field's own wording and markup, so the two surfaces cannot teach
 * two different vocabularies.
 */
export class StatusCriterion extends Criterion {
  public selection: StateSelection = {
    modifier: "",
    included: [],
    excluded: [],
  };

  protected cloneValues(): void {
    this.selection = {
      modifier: this.selection.modifier,
      included: [...this.selection.included],
      excluded: [...this.selection.excluded],
    };
  }

  public isValid(): boolean {
    const selection = this.selection;
    return !!(
      selection.modifier ||
      selection.included.length ||
      selection.excluded.length
    );
  }

  public getLabel(_intl: CriterionIntl): string {
    return stateSelectionLabel(this.selection);
  }

  public toQueryParams(): Record<string, unknown> {
    return {
      type: this.criterionOption.type,
      modifier: this.selection.modifier,
      included: [...this.selection.included],
      excluded: [...this.selection.excluded],
    };
  }

  public fromDecodedParams(input: unknown): void {
    const decoded = (input ?? {}) as {
      modifier?: unknown;
      included?: unknown;
      excluded?: unknown;
    };
    const values = (raw: unknown): string[] =>
      Array.isArray(raw)
        ? raw
            .map(String)
            .filter((value) =>
              STATE_VALUES.includes(value as (typeof STATE_VALUES)[number])
            )
        : [];
    const included = values(decoded.included);
    this.selection = {
      modifier:
        decoded.modifier === "any" || decoded.modifier === "none"
          ? decoded.modifier
          : "",
      included,
      excluded: values(decoded.excluded),
    };
  }

  public applyToCriterionInput(input: Record<string, unknown>): void {
    input[this.criterionOption.type] = {
      modifier: this.selection.modifier,
      value: [...this.selection.included],
      excluded: [...this.selection.excluded],
    };
  }
}

export const StatusCriterionOption = new NativeCriterionOption({
  type: "status",
  messageID: "sdl.filter.state",
  ownLabel: "sdl.filter.state",
  makeCriterion: (option) => new StatusCriterion(option),
});
