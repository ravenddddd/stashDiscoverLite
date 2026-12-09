/**
 * Copied from Stash, ui/v2.5/src/components/List/Filters/DurationFilter.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash, ../DurationInput and ./criterion;
 * props are typed plainly.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
import { DurationInput } from "../../Shared/DurationInput";
import { FormGroup, React, useIntl } from "../../../stash";
import type { ModifierCriterion } from "../../../models/list-filter/criteria/criterion";
import type { INumberValue } from "../../../models/list-filter/types";
import { CriterionModifier } from "../../../models/list-filter/types";

export function DurationFilter(props: {
  criterion: ModifierCriterion<INumberValue>;
  onValueChanged: (value: INumberValue) => void;
}): unknown {
  const intl = useIntl();
  const modifier = props.criterion.modifier;

  function onChanged(v: number | null, property: "value" | "value2"): void {
    const { value } = props.criterion;
    value[property] = v ?? undefined;
    props.onValueChanged(value);
  }

  function renderTop(): unknown {
    let placeholder: string;
    if (
      modifier === CriterionModifier.GreaterThan ||
      modifier === CriterionModifier.Between ||
      modifier === CriterionModifier.NotBetween
    ) {
      placeholder = intl.formatMessage({ id: "criterion.greater_than" });
    } else if (modifier === CriterionModifier.LessThan) {
      placeholder = intl.formatMessage({ id: "criterion.less_than" });
    } else {
      placeholder = intl.formatMessage({ id: "criterion.value" });
    }

    return (
      <FormGroup>
        <DurationInput
          value={props.criterion.value?.value}
          setValue={(v) => onChanged(v, "value")}
          placeholder={placeholder}
        />
      </FormGroup>
    );
  }

  function renderBottom(): unknown {
    if (
      modifier !== CriterionModifier.Between &&
      modifier !== CriterionModifier.NotBetween
    ) {
      return undefined;
    }

    return (
      <FormGroup>
        <DurationInput
          value={props.criterion.value?.value2}
          setValue={(v) => onChanged(v, "value2")}
          placeholder={intl.formatMessage({ id: "criterion.less_than" })}
        />
      </FormGroup>
    );
  }

  return (
    <>
      {renderTop()}
      {renderBottom()}
    </>
  );
}
