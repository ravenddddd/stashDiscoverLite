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
import ReactDatePicker from "react-datepicker";
import {
  faCalendar,
  FormControl,
  FormGroup,
  Icon,
  React,
  useIntl,
} from "../stash";
import type { ModifierCriterion } from "./criterion";
import type { IDateValue } from "./types";
import { CriterionModifier } from "./types";

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** `YYYY-MM-DD` as a local `Date`, or undefined when it is not one. */
function parseDate(value: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!match) return undefined;
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3])
  );
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** The field's own wire format, which is also what the backend compares. */
function formatDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * One date field: a text input and a calendar button.
 *
 * The button is react-datepicker's custom input, so the library opens its
 * popup on it and writes the picked day back through `onChange`; the text
 * field stays ours, which is what lets a reader type a partial date without
 * the popup fighting the keystrokes.
 */
const PORTAL_ID = "sdl-date-picker-portal";

function DateField(props: {
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}): unknown {
  const selected = parseDate(props.value);

  // The picker's popup portals out of the dialog so the modal's own overflow
  // cannot clip it. react-datepicker wants the container to exist already; it
  // is created once and left in the page, the way Stash keeps its own.
  React.useEffect(() => {
    if (document.getElementById(PORTAL_ID)) return;
    const container = document.createElement("div");
    container.id = PORTAL_ID;
    document.body.appendChild(container);
  }, []);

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
      <ReactDatePicker
        selected={selected}
        onChange={(date: Date | null) =>
          props.onChange(date ? formatDate(date) : "")
        }
        customInput={
          <button
            type="button"
            className="btn btn-secondary date-picker-button"
          >
            <Icon icon={faCalendar} />
          </button>
        }
        showMonthDropdown
        showYearDropdown
        scrollableMonthYearDropdown
        yearDropdownItemNumber={100}
        maxDate={new Date()}
        portalId={PORTAL_ID}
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
