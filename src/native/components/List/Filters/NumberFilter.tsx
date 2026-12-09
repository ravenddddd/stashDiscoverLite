/**
 * Copied from Stash, ui/v2.5/src/components/List/Filters/NumberFilter.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash; props are typed plainly, and Stash's
 * `NumberField` is a `Form.Control` with the same props, so it is used
 * directly.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
import { FormControl, FormGroup, React, useIntl } from "../../../stash";
import type { NumberCriterion } from "../../../models/list-filter/criteria/criterion";
import type { INumberValue } from "../../../models/list-filter/types";
import { CriterionModifier } from "../../../models/list-filter/types";

function NumberField(props: {
  value: number | string;
  placeholder: string;
  onChange: (event: { target: { value: string } }) => void;
}): unknown {
  return (
    <FormControl
      className="btn-secondary"
      type="number"
      onChange={props.onChange}
      value={props.value}
      placeholder={props.placeholder}
    />
  );
}

export function NumberFilter(props: {
  criterion: NumberCriterion;
  onValueChanged: (value: INumberValue) => void;
}): unknown {
  const intl = useIntl();
  const { value } = props.criterion;

  function onChanged(
    event: { target: { value: string } },
    property: "value" | "value2"
  ): void {
    const numericValue = Number.parseInt(event.target.value, 10);
    const valueCopy = { ...value };
    valueCopy[property] = !Number.isNaN(numericValue) ? numericValue : 0;
    props.onValueChanged(valueCopy);
  }

  const modifier = props.criterion.modifier;

  let equalsControl: unknown = null;
  if (
    modifier === CriterionModifier.Equals ||
    modifier === CriterionModifier.NotEquals
  ) {
    equalsControl = (
      <FormGroup>
        <NumberField
          onChange={(e) => onChanged(e, "value")}
          value={value?.value ?? ""}
          placeholder={intl.formatMessage({ id: "criterion.value" })}
        />
      </FormGroup>
    );
  }

  let lowerControl: unknown = null;
  if (
    modifier === CriterionModifier.GreaterThan ||
    modifier === CriterionModifier.Between ||
    modifier === CriterionModifier.NotBetween
  ) {
    lowerControl = (
      <FormGroup>
        <NumberField
          onChange={(e) => onChanged(e, "value")}
          value={value?.value ?? ""}
          placeholder={intl.formatMessage({ id: "criterion.greater_than" })}
        />
      </FormGroup>
    );
  }

  let upperControl: unknown = null;
  if (
    modifier === CriterionModifier.LessThan ||
    modifier === CriterionModifier.Between ||
    modifier === CriterionModifier.NotBetween
  ) {
    upperControl = (
      <FormGroup>
        <NumberField
          onChange={(e) =>
            onChanged(
              e,
              modifier === CriterionModifier.LessThan ? "value" : "value2"
            )
          }
          value={
            (modifier === CriterionModifier.LessThan
              ? value?.value
              : value?.value2) ?? ""
          }
          placeholder={intl.formatMessage({ id: "criterion.less_than" })}
        />
      </FormGroup>
    );
  }

  return (
    <>
      {equalsControl}
      {lowerControl}
      {upperControl}
    </>
  );
}
