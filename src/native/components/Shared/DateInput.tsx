/**
 * Copied from Stash, ui/v2.5/src/components/Shared/DateInput.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from `./stash`; the fuzzy date helpers are the ones
 * from Stash's `utils/text`; only the date half of `isTime` is carried (the
 * filter has no date-time criterion), and `BulkUpdateDateInput` is not
 * copied. `allowFuture` drops the today cap for a release date, which can be
 * in the future (an upcoming pre-order). The picker is the same
 * `react-datepicker@4.10.0` Stash bundles, and its stylesheet ships with the
 * plugin beside its own (`src/styles/`).
 */
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "../../stash";
import DatePicker from "react-datepicker";
import {
  Button,
  faCalendar,
  FormControl,
  FormControlFeedback,
  Icon,
  InputGroup,
  InputGroupAppend,
  PatchComponent,
  useIntl,
} from "../../stash";

/** Stash's `TextUtils.stringToFuzzyDate`: a partial `YYYY[-MM[-DD]]`. */
function stringToFuzzyDate(value: string): Date | null {
  if (!value) return null;
  const parts = value.split("-");
  let year = Number(parts[0]);
  if (Number.isNaN(year)) year = new Date().getFullYear();
  let monthIndex = 0;
  if (parts.length > 1) {
    monthIndex = Math.max(0, Number(parts[1]) - 1);
    if (monthIndex > 11 || Number.isNaN(monthIndex)) monthIndex = 0;
  }
  let day = 1;
  if (parts.length > 2) {
    day = Number(parts[2]);
    if (day > 31 || Number.isNaN(day)) day = 1;
  }
  return new Date(year, monthIndex, day, 0, 0, 0, 0);
}

/** Stash's `TextUtils.dateToString`. */
function dateToString(date: Date): string {
  return `${date.getFullYear()}-${(date.getMonth() + 1)
    .toString()
    .padStart(2, "0")}-${date.getDate().toString().padStart(2, "0")}`;
}

const _DateInput = (props: {
  groupClassName?: string;
  className?: string;
  disabled?: boolean;
  value: string;
  onValueChange(value: string): void;
  placeholder?: string;
  placeholderOverride?: string;
  error?: string;
  appendBefore?: unknown;
  appendAfter?: unknown;
  /** Allow dates after today: a release date can be a future pre-order. */
  allowFuture?: boolean;
}): unknown => {
  const intl = useIntl();
  const date = stringToFuzzyDate(props.value);

  const formatHint = intl.formatMessage({ id: "date_format" });
  const placeholderText = props.placeholder
    ? `${props.placeholder} (${formatHint})`
    : formatHint;

  const picker = props.disabled ? null : (
    <DatePicker
      selected={date}
      onChange={(value: Date | null) =>
        props.onValueChange(value ? dateToString(value) : "")
      }
      customInput={
        <Button variant="secondary">
          <Icon icon={faCalendar} />
        </Button>
      }
      showMonthDropdown
      showYearDropdown
      scrollableMonthYearDropdown
      scrollableYearDropdown
      maxDate={props.allowFuture ? undefined : new Date()}
      yearDropdownItemNumber={100}
      portalId="date-picker-portal"
    />
  );

  return (
    <InputGroup
      hasValidation
      className={props.groupClassName ?? "date-input-group"}
    >
      <FormControl
        className={props.className ?? "date-input text-input"}
        disabled={props.disabled}
        value={props.value}
        onChange={(event: { currentTarget: { value: string } }) =>
          props.onValueChange(event.currentTarget.value)
        }
        placeholder={
          props.disabled
            ? undefined
            : (props.placeholderOverride ?? placeholderText)
        }
        isInvalid={!!props.error}
      />
      <InputGroupAppend>
        {props.appendBefore}
        {picker}
        {props.appendAfter}
      </InputGroupAppend>
      {props.error ? (
        <FormControlFeedback type="invalid">{props.error}</FormControlFeedback>
      ) : null}
    </InputGroup>
  );
};

export const DateInput = PatchComponent("DateInput", _DateInput);
