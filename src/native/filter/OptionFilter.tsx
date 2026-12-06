// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * Copied from Stash, ui/v2.5/src/components/List/filters/OptionFilter.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash; props are typed plainly; the label is
 * the option's own word rather than its raw value (Stash's options are always
 * words already) through `optionLabels`, or through the option's `labelOf`
 * when its words live in Stash's catalogs — the plugin's gender values are
 * Stash spellings whose words Stash already carries as `gender_types.*`.
 */
import { t } from "@/lib/i18n";
import { FormCheck, React, useIntl } from "../stash";
import {
  type CriterionOption,
  criterionName,
  type CriterionValue,
  type ModifierCriterion,
  type ModifierCriterionOption,
} from "./criterion";
import type { ListFilterModel } from "./filter";
import {
  getModifierCandidates,
  type ModifierValue,
  modifierValueToModifier,
} from "./LabeledIdFilter";
import { SidebarListFilter, type Option } from "./SidebarListFilter";
import { CriterionModifier } from "./types";

/**
 * The word for one option value: the option's own `labelOf` when its words
 * live in Stash's catalogs, else its `optionLabels` key in the plugin's, else
 * the value itself.
 */
function labelOfOption(option: CriterionOption): (value: string) => string {
  const labels = option.optionLabels ?? {};
  return (
    option.labelOf ??
    ((value: string) => (labels[value] ? t(labels[value]) : value))
  );
}

export function OptionFilter(props: {
  criterion: ModifierCriterion<CriterionValue>;
  setCriterion: (c: ModifierCriterion<CriterionValue>) => void;
}): unknown {
  function onSelect(value: string): void {
    const next = props.criterion.clone() as ModifierCriterion<CriterionValue>;
    next.value = (next.value === value ? "" : value) as CriterionValue;
    props.setCriterion(next);
  }

  const { options } = props.criterion.modifierCriterionOption();
  const labelOf = labelOfOption(props.criterion.criterionOption);

  return (
    <div className="option-list-filter">
      {(options ?? []).map((option) => {
        const value = option.toString();
        return (
          <FormCheck
            id={`${props.criterion.getId()}-${value}`}
            key={value}
            onChange={() => onSelect(value)}
            checked={props.criterion.value === value}
            type="radio"
            label={labelOf(value)}
          />
        );
      })}
    </div>
  );
}

/**
 * A multi-value option criterion: one checkbox per value.
 *
 * The gender criterion is the user: Stash's gender filter is a list of
 * values with an include/exclude modifier, so its editor is the list rather
 * than the single radio the library criterion draws.
 */
export function OptionListFilter(props: {
  criterion: ModifierCriterion<string[]>;
  setCriterion: (c: ModifierCriterion<string[]>) => void;
}): unknown {
  const { options } = props.criterion.modifierCriterionOption();
  const labelOf = labelOfOption(props.criterion.criterionOption);
  const value = props.criterion.value;

  function onSelect(option: string): void {
    const next = props.criterion.clone() as ModifierCriterion<string[]>;
    next.value = value.includes(option)
      ? value.filter((item) => item !== option)
      : [...value, option];
    props.setCriterion(next);
  }

  return (
    <div className="option-list-filter">
      {(options ?? []).map((option) => {
        const key = option.toString();
        return (
          <FormCheck
            id={`${props.criterion.getId()}-${key}`}
            key={key}
            onChange={() => onSelect(key)}
            checked={value.includes(key)}
            type="checkbox"
            label={labelOf(key)}
          />
        );
      })}
    </div>
  );
}

/** A valued criterion as a sidebar list: its options plus the null modifiers. */
export function SidebarOptionFilter(props: {
  title?: unknown;
  option: ModifierCriterionOption;
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
  sectionID?: string;
}): unknown {
  const intl = useIntl();
  // The option is a stable module value, so keying the memo on it keeps the
  // fallback closure stable too.
  const labelOf = React.useMemo(
    () => labelOfOption(props.option),
    [props.option]
  );
  const criteria = props.filter.criteriaFor(props.option.type) as
    | ModifierCriterion<string[]>[]
    | undefined;
  const list = criteria ?? [];
  const criterion = list[0] ?? null;
  const criterionOptions = (props.option.options ?? []).map(String);
  const currentValues = list.flatMap((entry) => entry.value ?? []);
  const hasNullModifiers =
    props.option.modifierOptions.includes(CriterionModifier.IsNull) &&
    props.option.modifierOptions.includes(CriterionModifier.NotNull);

  const selected: Option[] = React.useMemo(() => {
    if (!criterion) return [];
    if (criterion.modifier === CriterionModifier.IsNull) {
      return [
        {
          id: "none",
          label: `(${intl.formatMessage({
            id: "criterion_modifier_values.none",
          })})`,
        },
      ];
    }
    if (criterion.modifier === CriterionModifier.NotNull) {
      return [
        {
          id: "any",
          label: `(${intl.formatMessage({
            id: "criterion_modifier_values.any",
          })})`,
        },
      ];
    }
    return criterionOptions
      .filter((value) => currentValues.includes(value))
      .map((value) => ({ id: value, label: labelOf(value) }));
  }, [criterion, criterionOptions, currentValues, intl, labelOf]);

  const modifierCandidates: Option[] = React.useMemo(() => {
    if (!hasNullModifiers) return [];
    return getModifierCandidates({
      modifier: criterion?.modifier ?? props.option.defaultModifier,
      defaultModifier: props.option.defaultModifier,
      hasExcluded: false,
      hasSelected: selected.length > 0,
      singleValue: true,
    }).map((value) => ({
      id: value,
      label: `(${intl.formatMessage({
        id: `criterion_modifier_values.${value}`,
      })})`,
      className: "modifier-object",
      canExclude: false,
    }));
  }, [criterion, hasNullModifiers, intl, props.option, selected]);

  const options: Option[] = React.useMemo(
    () => [
      ...modifierCandidates,
      ...criterionOptions
        .filter((value) => !currentValues.includes(value))
        .map((value) => ({ id: value, label: labelOf(value) })),
    ],
    [criterionOptions, currentValues, labelOf, modifierCandidates]
  );

  function onSelect(item: Option): void {
    const next = criterion ? criterion.clone() : props.option.makeCriterion();
    if (item.className === "modifier-object") {
      next.modifier = modifierValueToModifier(item.id as ModifierValue);
      next.value = [];
      props.setFilter(props.filter.replaceCriteria(props.option.type, [next]));
      return;
    }
    const values = next.value as string[];
    if (values.includes(item.id)) return;
    next.value = [...values, item.id];
    props.setFilter(props.filter.replaceCriteria(props.option.type, [next]));
  }

  function onUnselect(item: Option): void {
    if (item.className === "modifier-object") {
      const next = criterion ? criterion.clone() : props.option.makeCriterion();
      next.modifier = props.option.defaultModifier;
      props.setFilter(props.filter.replaceCriteria(props.option.type, [next]));
      return;
    }
    props.setFilter(props.filter.removeCriterion(props.option.type));
  }

  return (
    <SidebarListFilter
      title={props.title ?? criterionName(intl, props.option)}
      candidates={options}
      onSelect={onSelect}
      onUnselect={onUnselect}
      selected={selected}
      singleValue
      sectionID={props.sectionID ?? props.option.type}
    />
  );
}
