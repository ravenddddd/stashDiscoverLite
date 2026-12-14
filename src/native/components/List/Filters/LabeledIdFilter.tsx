/**
 * Copied from Stash, ui/v2.5/src/components/List/Filters/LabeledIdFilter.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash and the local criterion types; props are
 * typed plainly (the plugin's React shim has no `FC`); the dialog's Select-based
 * `LabeledIdFilter` is not copied (the plugin's dialog edits entity criteria
 * through `CriterionEditor`); hierarchical criteria and saved filters are gone
 * because the ported model has neither; `useCriterion` writes through the
 * model's public `replaceCriteria`/`removeCriterion`; `useCandidates` keeps the
 * row's `inLibrary` marker. The query state stays with the caller, whose source
 * is the plugin store rather than Stash's GraphQL hooks.
 */
import { React, useIntl } from "../../../stash";
import type {
  CriterionOption,
  ObjectsCriterion,
} from "../../../models/list-filter/criteria/criterion";
import type { ListFilterModel } from "../../../models/list-filter/filter";
import type { Option } from "./SidebarListFilter";
import {
  CriterionModifier,
  type ILabeledId,
} from "../../../models/list-filter/types";

export type ModifierValue = "any" | "none" | "any_of" | "only";

/** The catalog key for each "(any)"-style candidate. */
export const MODIFIER_VALUE_KEYS: Record<ModifierValue, string> = {
  any: "native.criterion_modifier_values.any",
  none: "native.criterion_modifier_values.none",
  any_of: "native.criterion_modifier_values.any_of",
  only: "native.criterion_modifier_values.only",
};

/** The "(any)" / "(none)" / "(any of)" / "(only)" candidates. */
export function getModifierCandidates(props: {
  modifier: CriterionModifier;
  defaultModifier: CriterionModifier;
  hasSelected?: boolean;
  hasExcluded?: boolean;
  singleValue?: boolean;
}): ModifierValue[] {
  const { modifier, defaultModifier, hasSelected, hasExcluded, singleValue } =
    props;
  const out: ModifierValue[] = [];
  if (modifier === defaultModifier && !hasSelected && !hasExcluded) {
    out.push("any", "none");
  }
  if (!singleValue && modifier === defaultModifier && hasSelected) {
    out.push("any_of");
  }
  if (
    !singleValue &&
    modifier === defaultModifier &&
    hasSelected &&
    !hasExcluded
  ) {
    out.push("only");
  }
  return out;
}

export function modifierValueToModifier(key: ModifierValue): CriterionModifier {
  switch (key) {
    case "any":
      return CriterionModifier.NotNull;
    case "none":
      return CriterionModifier.IsNull;
    case "any_of":
      return CriterionModifier.Includes;
    case "only":
      return CriterionModifier.Equals;
  }
  throw new Error("Invalid modifier value");
}

function getDefaultModifier(singleValue: boolean): CriterionModifier {
  return singleValue
    ? CriterionModifier.Includes
    : CriterionModifier.IncludesAll;
}

/** The list's criterion for one option, and the writer that keeps it valid. */
export function useCriterion(
  option: CriterionOption,
  filter: ListFilterModel,
  setFilter: (filter: ListFilterModel) => void
): {
  criterion: ObjectsCriterion;
  setCriterion(next: ObjectsCriterion): void;
} {
  const criterion = React.useMemo(() => {
    const found = filter.criteria.find(
      (entry) => entry.criterionOption.type === option.type
    );
    return (found ?? filter.makeCriterion(option.type)) as ObjectsCriterion;
  }, [filter, option]);
  const setCriterion = React.useCallback(
    (next: ObjectsCriterion) => {
      setFilter(
        next.isValid()
          ? filter.replaceCriteria(option.type, [next])
          : filter.removeCriterion(option.type)
      );
    },
    [filter, option.type, setFilter]
  );
  return { criterion, setCriterion };
}

/** The rows a labeled-id criterion shows: modifier chips, included, excluded. */
export function useSelectionState(props: {
  criterion: ObjectsCriterion;
  setCriterion: (next: ObjectsCriterion) => void;
  singleValue: boolean;
}): {
  selected: Option[];
  excluded: Option[];
  includingOnly: boolean;
  onSelect(item: Option, exclude: boolean): void;
  onUnselect(item: Option, exclude: boolean): void;
} {
  const intl = useIntl();
  const { criterion, setCriterion, singleValue } = props;
  const defaultModifier = getDefaultModifier(singleValue);
  const modifier = criterion.modifier;
  const items = criterion.value.items;
  const excludedItems = criterion.value.excluded;

  const selectedModifiers = {
    any: modifier === CriterionModifier.NotNull,
    none: modifier === CriterionModifier.IsNull,
    any_of: !singleValue && modifier === CriterionModifier.Includes,
    only: !singleValue && modifier === CriterionModifier.Equals,
  };

  const selected = React.useMemo(() => {
    const modifierValues: Option[] = Object.entries(selectedModifiers)
      .filter(([, on]) => on)
      .map(([key]) => ({
        id: key,
        label: `(${intl.formatMessage({
          id: MODIFIER_VALUE_KEYS[key as ModifierValue],
        })})`,
        className: "modifier-object",
      }));
    return modifierValues.concat(
      items.map((entry) => ({ id: entry.id, label: entry.label }))
    );
  }, [intl, selectedModifiers, items]);

  const excluded = React.useMemo(
    () => excludedItems.map((entry) => ({ id: entry.id, label: entry.label })),
    [excludedItems]
  );

  const includingOnly = modifier === CriterionModifier.Equals;
  const excludingOnly =
    modifier === CriterionModifier.Excludes ||
    modifier === CriterionModifier.NotEquals;

  const onSelect = React.useCallback(
    (item: Option, exclude: boolean) => {
      const next = criterion.clone() as ObjectsCriterion;
      if (item.className === "modifier-object") {
        next.modifier = modifierValueToModifier(item.id as ModifierValue);
        setCriterion(next);
        return;
      }
      // If only exclude is allowed, the click adds to the excluded half.
      const target = excludingOnly ? true : exclude;
      const value = {
        id: item.id,
        label: item.label,
        inLibrary: item.inLibrary,
      };
      if (target) {
        next.value.excluded = [...(next.value.excluded ?? []), value];
      } else {
        next.value.items = [...next.value.items, value];
      }
      setCriterion(next);
    },
    [criterion, excludingOnly, setCriterion]
  );

  const onUnselect = React.useCallback(
    (item: Option, exclude: boolean) => {
      if (item.className === "modifier-object") {
        const next = criterion.clone() as ObjectsCriterion;
        next.modifier = defaultModifier;
        setCriterion(next);
        return;
      }
      // Removing one entry is not removing the criterion: the list keeps the
      // rest, and `setCriterion` drops it only when nothing is left.
      const next = criterion.clone() as ObjectsCriterion;
      if (exclude) {
        next.value.excluded = (next.value.excluded ?? []).filter(
          (entry) => entry.id !== item.id
        );
      } else {
        next.value.items = next.value.items.filter(
          (entry) => entry.id !== item.id
        );
      }
      setCriterion(next);
    },
    [criterion, defaultModifier, setCriterion]
  );

  return { selected, excluded, includingOnly, onSelect, onUnselect };
}

/** The candidate rows for the query's answer, minus what is already chosen. */
export function useCandidates(props: {
  criterion: ObjectsCriterion;
  queryResults: ILabeledId[] | undefined;
  selected: Option[];
  excluded: Option[];
  singleValue: boolean;
}): { candidates: Option[]; modifierCandidates: Option[] } {
  const intl = useIntl();
  const { criterion, queryResults, selected, excluded, singleValue } = props;
  const modifier = criterion.modifier;

  const results = React.useMemo(() => {
    if (
      !queryResults ||
      modifier === CriterionModifier.IsNull ||
      modifier === CriterionModifier.NotNull
    ) {
      return [];
    }
    return queryResults.filter(
      (row) =>
        selected.find((entry) => entry.id === row.id) === undefined &&
        excluded.find((entry) => entry.id === row.id) === undefined
    );
  }, [queryResults, modifier, selected, excluded]);

  const candidates = React.useMemo(
    () =>
      results.map((row) => ({
        id: row.id,
        label: row.label,
        inLibrary: row.inLibrary,
      })),
    [results]
  );

  const defaultModifier = getDefaultModifier(singleValue);
  const modifierCandidates = React.useMemo(
    () =>
      getModifierCandidates({
        modifier,
        defaultModifier,
        hasSelected: selected.length > 0,
        hasExcluded: excluded.length > 0,
        singleValue,
      }).map((value) => ({
        id: value,
        label: `(${intl.formatMessage({
          id: MODIFIER_VALUE_KEYS[value],
        })})`,
        className: "modifier-object",
        canExclude: false,
      })),
    [defaultModifier, intl, modifier, selected, excluded, singleValue]
  );

  return { candidates, modifierCandidates };
}
