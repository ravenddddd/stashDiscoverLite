// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * Copied from Stash, ui/v2.5/src/components/List/filters/OptionFilter.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash; props are typed plainly; the label is
 * the option's own word rather than its raw value (Stash's options are always
 * words already) through `optionLabels`; the sidebar section is not copied —
 * the performer filter draws its gender section from the same criterion.
 */
import { t } from "@/lib/i18n";
import { FormCheck, React } from "../stash";
import type { CriterionValue, ModifierCriterion } from "./criterion";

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
  const labels = props.criterion.criterionOption.optionLabels ?? {};

  return (
    <div className="option-list-filter">
      {(options ?? []).map((option) => {
        const value = option.toString();
        const key = labels[value];
        return (
          <FormCheck
            id={`${props.criterion.getId()}-${value}`}
            key={value}
            onChange={() => onSelect(value)}
            checked={props.criterion.value === value}
            type="radio"
            label={key ? t(key) : value}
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
  const labels = props.criterion.criterionOption.optionLabels ?? {};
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
            label={labels[key] ? t(labels[key]) : key}
          />
        );
      })}
    </div>
  );
}
