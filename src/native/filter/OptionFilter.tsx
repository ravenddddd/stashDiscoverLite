// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * Copied from Stash, ui/v2.5/src/components/List/filters/OptionFilter.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash; props are typed plainly; the label is
 * the option's own word rather than its raw value (Stash's options are always
 * words already) through `optionLabels`; `OptionListFilter` and
 * `SidebarOptionFilter` are not copied — the plugin's only option criterion is
 * single-valued and is not a sidebar section.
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
