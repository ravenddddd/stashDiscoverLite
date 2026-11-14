// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * Copied from Stash, ui/v2.5/src/components/List/filters/DateFilter.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash; props are typed plainly. Stash's
 * `DateInput` lives in its own components directory; the shape is copied here
 * — its text field *is* the field, and the calendar is a separate control
 * that opens react-datepicker on a button, which is what keeps typing a date
 * and picking one on the same value.
 *
 * The picker is `react-datepicker@4.10.0`, the version Stash itself bundles,
 * and the stylesheet is not shipped with the plugin: Stash imports it into its
 * own page bundle, so the popup is already styled by the same rules. A host
 * that moved to another major version would style the popup differently — the
 * field keeps working, the calendar looks wrong — which is the cost of not
 * carrying a second copy of those rules.
 */
import { FormControl, FormGroup, React, useIntl } from "../stash";
import type { ModifierCriterion } from "./criterion";
import type { IDateValue } from "./types";
import { CriterionModifier } from "./types";

/**
 * One date field: a text input.
 *
 * The calendar this used to carry — `react-datepicker@4.10.0`, the version
 * Stash bundles — is wired through the same host React, but opening its popup
 * throws React error #130 inside Stash's page: some component type reaches
 * React as an object. It is not reproduced under jsdom (which uses its own
 * React), so it is parked rather than guessed at; see doc/todo.md. The wire
 * format was always this field's own (`YYYY-MM-DD`), so nothing else changes.
 */
function DateField(props: {
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}): unknown {
  return (
    <FormGroup className="date-input-group">
      <FormControl
        className="date-input text-input"
        value={props.value}
        onChange={(event: { currentTarget: { value: string } }) =>
          props.onChange(event.currentTarget.value)
        }
        placeholder={props.placeholder}
      />
    </FormGroup>
  );
}

export function DateFilter(props: {
  criterion: ModifierCriterion<IDateValue>;
  onValueChanged: (value: IDateValue) => void;
}): unknown {
  const intl = useIntl();
  const { value } = props.criterion;
  const modifier = props.criterion.modifier;

  function onChanged(newValue: string, property: "value" | "value2"): void {
    const valueCopy = { ...value };
    valueCopy[property] = newValue;
    props.onValueChanged(valueCopy);
  }

  const hint = intl.formatMessage({ id: "date_format" });

  let equalsControl: unknown = null;
  if (
    modifier === CriterionModifier.Equals ||
    modifier === CriterionModifier.NotEquals
  ) {
    equalsControl = (
      <DateField
        value={value?.value ?? ""}
        onChange={(v) => onChanged(v, "value")}
        placeholder={`${intl.formatMessage({ id: "criterion.value" })} (${hint})`}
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
        placeholder={`${intl.formatMessage({ id: "criterion.greater_than" })} (${hint})`}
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
        placeholder={`${intl.formatMessage({ id: "criterion.less_than" })} (${hint})`}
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
