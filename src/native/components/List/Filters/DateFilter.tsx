/**
 * Copied from Stash, ui/v2.5/src/components/List/Filters/DateFilter.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash; props are typed plainly. Stash's
 * `DateInput` lives in its own components directory; the shape is copied here
 * — its text field *is* the field, and the calendar is a separate control
 * that opens react-datepicker on a button, which is what keeps typing a date
 * and picking one on the same value. The `Form.Group` wrappers around each
 * control are not copied.
 *
 * The picker is `react-datepicker@4.10.0`, the version Stash itself bundles,
 * and the stylesheet is not shipped with the plugin: Stash imports it into its
 * own page bundle, so the popup is already styled by the same rules. A host
 * that moved to another major version would style the popup differently — the
 * field keeps working, the calendar looks wrong — which is the cost of not
 * carrying a second copy of those rules.
 */
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React, useIntl } from "../../../stash";
import { DateInput } from "../../Shared/DateInput";
import type { ModifierCriterion } from "../../../models/list-filter/criteria/criterion";
import type { IDateValue } from "../../../models/list-filter/types";
import { CriterionModifier } from "../../../models/list-filter/types";

/** One date field: Stash's `DateInput` (the text field and its calendar). */
function DateField(props: {
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  /** A release date can be in the future; a birth date cannot. */
  allowFuture?: boolean;
}): unknown {
  return (
    <DateInput
      value={props.value}
      onValueChange={props.onChange}
      placeholder={props.placeholder}
      allowFuture={props.allowFuture}
    />
  );
}

/** The one criterion whose dates can still be ahead of the reader. */
const FUTURE_DATE_CRITERIA = new Set(["date"]);

export function DateFilter(props: {
  criterion: ModifierCriterion<IDateValue>;
  onValueChanged: (value: IDateValue) => void;
}): unknown {
  const intl = useIntl();
  const { value } = props.criterion;
  const modifier = props.criterion.modifier;
  const allowFuture = FUTURE_DATE_CRITERIA.has(
    props.criterion.criterionOption.type
  );

  function onChanged(newValue: string, property: "value" | "value2"): void {
    const valueCopy = { ...value };
    valueCopy[property] = newValue;
    props.onValueChanged(valueCopy);
  }

  let equalsControl: unknown = null;
  if (
    modifier === CriterionModifier.Equals ||
    modifier === CriterionModifier.NotEquals
  ) {
    equalsControl = (
      <DateField
        value={value?.value ?? ""}
        onChange={(v) => onChanged(v, "value")}
        placeholder={intl.formatMessage({ id: "criterion.value" })}
        allowFuture={allowFuture}
      />
    );
  }

  let lowerControl: unknown = null;
  if (
    modifier === CriterionModifier.GreaterThan ||
    modifier === CriterionModifier.Between ||
    modifier === CriterionModifier.NotBetween
  ) {
    lowerControl = (
      <DateField
        value={value?.value ?? ""}
        onChange={(v) => onChanged(v, "value")}
        placeholder={intl.formatMessage({ id: "criterion.greater_than" })}
        allowFuture={allowFuture}
      />
    );
  }

  let upperControl: unknown = null;
  if (
    modifier === CriterionModifier.LessThan ||
    modifier === CriterionModifier.Between ||
    modifier === CriterionModifier.NotBetween
  ) {
    upperControl = (
      <DateField
        value={
          (modifier === CriterionModifier.LessThan
            ? value?.value
            : value?.value2) ?? ""
        }
        onChange={(v) =>
          onChanged(
            v,
            modifier === CriterionModifier.LessThan ? "value" : "value2"
          )
        }
        placeholder={intl.formatMessage({ id: "criterion.less_than" })}
        allowFuture={allowFuture}
      />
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
