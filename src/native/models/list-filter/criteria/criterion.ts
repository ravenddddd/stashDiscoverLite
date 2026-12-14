/**
 * Copied from Stash, ui/v2.5/src/models/list-filter/criteria/criterion.ts
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: `IntlShape` is the guarded intl the plugin's bridge answers
 * with; `CriterionModifier` is the local const object from ./types; the
 * saved-filter half of the model is gone (the plugin stores no filters);
 * the criterion classes whose data the catalog does not hold are gone, and
 * performers/studios/tags share one class because the store treats all three
 * as id lists. The marker "unsupported" criterion stays: an address may
 * carry a criterion this version does not know, and dropping it silently
 * would apply a different filter than the one the link named.
 *
 * The kept classes differ from upstream in four places: the id-list option
 * includes `Excludes` (studios as well, where Stash offers Includes/IsNull/
 * NotNull); `BooleanCriterion` emits `{ value, modifier }` instead of a bare
 * boolean, which is the shape the catalog's criteria reader expects;
 * `createNumberCriterionOption` is mandatory and the nullable variant is
 * `createNullableNumberCriterionOption`; and `ownLabel`/`optionLabels`/
 * `labelOf` plus `OptionCriterion` are additions for labels that mix host and
 * plugin wording. The sfw helpers (`sfwMessageID`, `sfwContentMode`) are gone.
 */
import { formatDuration } from "@/lib/format";
import { t } from "@/lib/i18n";
import { countryName } from "@/lib/country-options";
import type {
  CriterionModifier as CriterionModifierValue,
  CriterionType,
  IDateValue,
  IGenderFilterValue,
  ILabeledId,
  ILabeledValueListValue,
  INumberValue,
} from "../types";
import { CriterionModifier } from "../types";

/** The bits of react-intl's `intl` the labels use. */
interface Intl {
  formatMessage(
    descriptor: { id: string; defaultMessage?: string },
    values?: Record<string, string | number>
  ): string;
}

/**
 * The word a criterion goes by.
 *
 * An option with `ownLabel` names a key in the plugin's own catalogs; every
 * other one names a Stash message id, so its wording (and its translation)
 * comes from the host. The plugin's keys are the ones Stash has no word for —
 * an option the catalog invented, like the library one.
 */
export function criterionName(intl: Intl, option: CriterionOption): string {
  return option.ownLabel
    ? t(option.ownLabel)
    : intl.formatMessage({ id: option.messageID });
}

/**
 * The word for one option value: the option's own `labelOf` when its words
 * live in Stash's catalogs, else its `optionLabels` key in the plugin's, else
 * the value itself.
 */
export function optionValueLabel(
  option: CriterionOption,
  value: string
): string {
  if (option.labelOf) return option.labelOf(value);
  const key = option.optionLabels?.[value];
  return key ? t(key) : value;
}

type Option = string | number;
export type CriterionValue =
  | string
  | string[]
  | ILabeledId[]
  | ILabeledValueListValue
  | INumberValue
  | IDateValue
  | IGenderFilterValue;

const modifierMessageIDs: Record<string, string> = {
  [CriterionModifier.Equals]: "native.criterion_modifier.equals",
  [CriterionModifier.NotEquals]: "native.criterion_modifier.not_equals",
  [CriterionModifier.GreaterThan]: "native.criterion_modifier.greater_than",
  [CriterionModifier.LessThan]: "native.criterion_modifier.less_than",
  [CriterionModifier.IsNull]: "native.criterion_modifier.is_null",
  [CriterionModifier.NotNull]: "native.criterion_modifier.not_null",
  [CriterionModifier.Includes]: "native.criterion_modifier.includes",
  [CriterionModifier.IncludesAll]: "native.criterion_modifier.includes_all",
  [CriterionModifier.Excludes]: "native.criterion_modifier.excludes",
  [CriterionModifier.MatchesRegex]: "native.criterion_modifier.matches_regex",
  [CriterionModifier.NotMatchesRegex]:
    "native.criterion_modifier.not_matches_regex",
  [CriterionModifier.Between]: "native.criterion_modifier.between",
  [CriterionModifier.NotBetween]: "native.criterion_modifier.not_between",
};

export abstract class Criterion {
  public criterionOption: CriterionOption;

  constructor(type: CriterionOption) {
    this.criterionOption = type;
  }

  public isValid(): boolean {
    return true;
  }

  public clone() {
    const ret = Object.assign(Object.create(Object.getPrototypeOf(this)), this);
    ret.cloneValues();
    return ret;
  }

  protected cloneValues(): void {}

  public abstract getLabel(intl: Intl): string;

  public getId(): string {
    return `${this.criterionOption.type}`;
  }

  public abstract toQueryParams(): Record<string, unknown>;

  /** Restores the criterion from the decoded `c=` entry. */
  public abstract fromDecodedParams(input: unknown): void;

  /** Writes this criterion into the request the backend reads. */
  public abstract applyToCriterionInput(input: Record<string, unknown>): void;
}

// V = criterion value type
export abstract class ModifierCriterion<
  V extends CriterionValue,
> extends Criterion {
  protected _modifier!: CriterionModifierValue;
  public get modifier(): CriterionModifierValue {
    return this._modifier;
  }
  public set modifier(value: CriterionModifierValue) {
    this._modifier = value;
  }

  protected _value!: V;
  public get value(): V {
    return this._value;
  }
  public set value(newValue: V) {
    this._value = newValue;
  }

  public isValid(): boolean {
    return true;
  }

  protected abstract getLabelValue(intl: Intl): string;

  constructor(type: ModifierCriterionOption, value: V) {
    super(type);
    this.modifier = type.defaultModifier;
    this.value = value;
  }

  public modifierCriterionOption() {
    return this.criterionOption as ModifierCriterionOption;
  }

  public static getModifierLabel(intl: Intl, modifier: CriterionModifierValue) {
    const modifierMessageID = modifierMessageIDs[modifier];
    return modifierMessageID
      ? intl.formatMessage({ id: modifierMessageID })
      : "";
  }

  public getLabel(intl: Intl): string {
    const modifierString = ModifierCriterion.getModifierLabel(
      intl,
      this.modifier
    );
    let valueString = "";

    if (
      this.modifier !== CriterionModifier.IsNull &&
      this.modifier !== CriterionModifier.NotNull
    ) {
      valueString = this.getLabelValue(intl);
    }

    return intl.formatMessage(
      { id: "criterion_modifier.format_string" },
      {
        criterion: criterionName(intl, this.criterionOption),
        modifierString,
        valueString,
      }
    );
  }

  public toQueryParams(): Record<string, unknown> {
    const encoded: Record<string, unknown> = {
      type: this.criterionOption.type,
      modifier: this.modifier,
    };

    if (
      this.modifier !== CriterionModifier.IsNull &&
      this.modifier !== CriterionModifier.NotNull
    ) {
      encoded.value = this.encodeValue();
    }

    return encoded;
  }

  protected encodeValue(): unknown {
    return this.value;
  }

  protected decodeValue(v: unknown) {
    if (v !== undefined && v !== null) {
      this.value = v as V;
    }
  }

  public fromDecodedParams(input: unknown): void {
    const c = input as { modifier: CriterionModifierValue; value?: unknown };
    this.modifier = c.modifier;
    this.decodeValue(c.value);
  }

  public applyToCriterionInput(input: Record<string, unknown>) {
    input[this.criterionOption.type] = this.toCriterionInput();
  }

  protected toCriterionInput(): unknown {
    return {
      value: this.value,
      modifier: this.modifier,
    };
  }
}

type InputType =
  | "number"
  | "text"
  | "performers"
  | "studios"
  | "tags"
  | undefined;

type MakeCriterionFn = (o: CriterionOption) => Criterion;

interface ICriterionOptionParams {
  messageID: string;
  type: CriterionType;
  makeCriterion: MakeCriterionFn;
  hidden?: boolean;
  /** A key in the plugin's catalogs, for a criterion Stash has no word for. */
  ownLabel?: string;
  /** The value words for an option criterion, by value; plugin keys. */
  optionLabels?: Record<string, string>;
  /**
   * The host's word for one option value, when it lives in Stash's catalogs
   * rather than the plugin's — the gender values, whose words Stash already
   * carries as `gender_types.*`.
   */
  labelOf?: (value: string) => string;
}

export class CriterionOption {
  public readonly type: CriterionType;
  public readonly messageID: string;
  public readonly makeCriterionFn: MakeCriterionFn;
  public readonly hidden: boolean = false;
  public readonly ownLabel?: string;
  public readonly optionLabels?: Record<string, string>;
  public readonly labelOf?: (value: string) => string;

  constructor(options: ICriterionOptionParams) {
    this.type = options.type;
    this.messageID = options.messageID;
    this.makeCriterionFn = options.makeCriterion;
    this.hidden = options.hidden ?? false;
    this.ownLabel = options.ownLabel;
    this.optionLabels = options.optionLabels;
    this.labelOf = options.labelOf;
  }

  public makeCriterion() {
    return this.makeCriterionFn(this);
  }
}

interface IModifierCriterionOptionParams extends ICriterionOptionParams {
  inputType?: InputType;
  modifierOptions?: CriterionModifierValue[];
  defaultModifier?: CriterionModifierValue;
  options?: Option[];
}

export class ModifierCriterionOption extends CriterionOption {
  public readonly modifierOptions: CriterionModifierValue[];
  public readonly defaultModifier: CriterionModifierValue;
  public readonly options: Option[] | undefined;
  public readonly inputType: InputType;

  constructor(options: IModifierCriterionOptionParams) {
    super(options);
    this.modifierOptions = options.modifierOptions ?? [];
    this.defaultModifier = options.defaultModifier ?? CriterionModifier.Equals;
    this.options = options.options;
    this.inputType = options.inputType;
  }
}

/**
 * Performers, studios and tags: an included list and an excluded list.
 *
 * Stash has three classes here because its studios carry a hierarchy and its
 * performers have their own saved-filter migration. The catalog stores all
 * three as plain id links, so one class answers for the three options and the
 * difference lives in the option's modifiers and input type.
 */
export class ObjectsCriterionOption extends ModifierCriterionOption {
  constructor(
    messageID: string,
    type: CriterionType,
    inputType: InputType,
    includeAll: boolean
  ) {
    const modifierOptions: CriterionModifierValue[] = includeAll
      ? [
          CriterionModifier.IncludesAll,
          CriterionModifier.Includes,
          CriterionModifier.Equals,
          CriterionModifier.IsNull,
          CriterionModifier.NotNull,
        ]
      : [
          CriterionModifier.Includes,
          CriterionModifier.Excludes,
          CriterionModifier.IsNull,
          CriterionModifier.NotNull,
        ];

    super({
      messageID,
      type,
      modifierOptions,
      defaultModifier: includeAll
        ? CriterionModifier.IncludesAll
        : CriterionModifier.Includes,
      inputType,
      makeCriterion: (o) => new ObjectsCriterion(o as ObjectsCriterionOption),
    });
  }
}

export class ObjectsCriterion extends ModifierCriterion<ILabeledValueListValue> {
  constructor(type: ModifierCriterionOption) {
    super(type, { items: [], excluded: [] });
  }

  public cloneValues() {
    this.value = {
      items: this.value.items.map((v) => ({ ...v })),
      excluded: this.value.excluded.map((v) => ({ ...v })),
    };
  }

  override set modifier(value: CriterionModifierValue) {
    this._modifier = value;

    // excluded only makes sense for includes and includes all
    if (
      value !== CriterionModifier.Includes &&
      value !== CriterionModifier.IncludesAll
    ) {
      this.value.excluded = [];
    }
  }

  override get modifier(): CriterionModifierValue {
    return this._modifier;
  }

  protected getLabelValue(_intl: Intl): string {
    return this.value.items.map((v) => v.label).join(", ");
  }

  public toCriterionInput() {
    return {
      value: this.value.items.map((v) => v.id),
      excludes: (this.value.excluded ?? []).map((v) => v.id),
      modifier: this.modifier,
    };
  }

  public isValid(): boolean {
    if (
      this.modifier === CriterionModifier.IsNull ||
      this.modifier === CriterionModifier.NotNull
    ) {
      return true;
    }

    return (
      this.value.items.length > 0 ||
      (this.value.excluded && this.value.excluded.length > 0)
    );
  }

  public getLabel(intl: Intl): string {
    let id = "criterion_modifier.format_string";
    let modifierString = ModifierCriterion.getModifierLabel(
      intl,
      this.modifier
    );
    let valueString = "";
    let excludedString = "";

    if (
      this.modifier !== CriterionModifier.IsNull &&
      this.modifier !== CriterionModifier.NotNull
    ) {
      valueString = this.value.items.map((v) => v.label).join(", ");

      if (this.value.excluded && this.value.excluded.length > 0) {
        if (this.value.items.length === 0) {
          modifierString = ModifierCriterion.getModifierLabel(
            intl,
            CriterionModifier.Excludes
          );
          valueString = this.value.excluded.map((v) => v.label).join(", ");
        } else {
          id = "criterion_modifier.format_string_excludes";
          excludedString = this.value.excluded.map((v) => v.label).join(", ");
        }
      }
    }

    return intl.formatMessage(
      { id },
      {
        criterion: intl.formatMessage({ id: this.criterionOption.messageID }),
        modifierString,
        valueString,
        excludedString,
      }
    );
  }
}

class StringCriterionOption extends ModifierCriterionOption {
  constructor(
    options: Partial<
      Omit<IModifierCriterionOptionParams, "messageID" | "type">
    > &
      Pick<IModifierCriterionOptionParams, "messageID" | "type">
  ) {
    super({
      modifierOptions: [
        CriterionModifier.Equals,
        CriterionModifier.NotEquals,
        CriterionModifier.Includes,
        CriterionModifier.Excludes,
        CriterionModifier.IsNull,
        CriterionModifier.NotNull,
        CriterionModifier.MatchesRegex,
        CriterionModifier.NotMatchesRegex,
      ],
      defaultModifier: CriterionModifier.Equals,
      inputType: "text",
      makeCriterion: (o) => new StringCriterion(o as ModifierCriterionOption),
      ...options,
    });
  }
}

export function createStringCriterionOption(
  type: CriterionType,
  messageID?: string
) {
  return new StringCriterionOption({ messageID: messageID ?? type, type });
}

export class StringCriterion extends ModifierCriterion<string> {
  constructor(type: ModifierCriterionOption) {
    super(type, "");
  }

  protected getLabelValue(_intl: Intl) {
    return this.value;
  }

  public isValid(): boolean {
    return (
      this.modifier === CriterionModifier.IsNull ||
      this.modifier === CriterionModifier.NotNull ||
      this.value.length > 0
    );
  }
}

/**
 * `CountryCriterion` from Stash, criteria/country.ts.
 *
 * The value is the ISO alpha-2 code; the chip shows the country's name, the
 * way Stash's own filter does, for the two modifiers where that reads right.
 */
class CountryCriterion extends StringCriterion {
  protected getLabelValue(intl: Intl): string {
    if (
      this.modifier === CriterionModifier.Equals ||
      this.modifier === CriterionModifier.NotEquals
    ) {
      return countryName(this.value) ?? this.value;
    }
    return super.getLabelValue(intl);
  }
}

export const CountryCriterionOption = new StringCriterionOption({
  messageID: "country",
  type: "country",
  makeCriterion: (option) =>
    new CountryCriterion(option as ModifierCriterionOption),
});

/** `BooleanCriterionOption` from Stash, criteria/criterion.ts. */
export class BooleanCriterionOption extends ModifierCriterionOption {
  constructor(messageID: string, value: CriterionType) {
    super({
      messageID,
      type: value,
      modifierOptions: [],
      defaultModifier: CriterionModifier.Equals,
      options: ["true", "false"],
      makeCriterion: (option) =>
        new BooleanCriterion(option as ModifierCriterionOption),
    });
  }
}

export class BooleanCriterion extends StringCriterion {
  public isValid(): boolean {
    return this.value === "true" || this.value === "false";
  }
}

export class MultiStringCriterion extends ModifierCriterion<string[]> {
  constructor(type: ModifierCriterionOption, value: string[] = []) {
    super(type, value);
  }

  public cloneValues(): void {
    this.value = this.value.slice();
  }

  protected getLabelValue(_intl: Intl): string {
    // A valued criterion carries codes; its option words them — the plugin's
    // catalog keys, or the host's own words through `labelOf` (the gender
    // list). A criterion whose values are already words passes through.
    return this.value
      .map((value) => optionValueLabel(this.criterionOption, value))
      .join(", ");
  }

  public isValid(): boolean {
    return (
      this.modifier === CriterionModifier.IsNull ||
      this.modifier === CriterionModifier.NotNull ||
      this.value.length > 0
    );
  }
}

/** A fixed list of named values (the library's missing/owned, say). */
export class OptionCriterion extends StringCriterion {
  protected getLabelValue(_intl: Intl) {
    const key = this.criterionOption.optionLabels?.[this.value];
    return key ? t(key) : this.value;
  }
}

export class NumberCriterionOption extends ModifierCriterionOption {
  constructor(messageID: string, value: CriterionType, mandatory: boolean) {
    // The order is Stash's own: a nullable number puts its null modifiers
    // between the comparisons and the range, a mandatory one has none.
    const modifierOptions: CriterionModifierValue[] = mandatory
      ? [
          CriterionModifier.Equals,
          CriterionModifier.NotEquals,
          CriterionModifier.GreaterThan,
          CriterionModifier.LessThan,
          CriterionModifier.Between,
          CriterionModifier.NotBetween,
        ]
      : [
          CriterionModifier.Equals,
          CriterionModifier.NotEquals,
          CriterionModifier.GreaterThan,
          CriterionModifier.LessThan,
          CriterionModifier.IsNull,
          CriterionModifier.NotNull,
          CriterionModifier.Between,
          CriterionModifier.NotBetween,
        ];

    super({
      messageID,
      type: value,
      modifierOptions,
      defaultModifier: CriterionModifier.Equals,
      inputType: "number",
      makeCriterion: (o) => new NumberCriterion(o as ModifierCriterionOption),
    });
  }
}

export function createNumberCriterionOption(
  value: CriterionType,
  messageID?: string
) {
  return new NumberCriterionOption(messageID ?? value, value, true);
}

/** Stash's ordinary number criterion: the null modifiers as well. */
export function createNullableNumberCriterionOption(
  value: CriterionType,
  messageID?: string
) {
  return new NumberCriterionOption(messageID ?? value, value, false);
}

class DurationCriterionOption extends NumberCriterionOption {
  constructor(messageID: string, value: CriterionType) {
    super(messageID, value, true);
  }
}

export function createDurationCriterionOption(
  value: CriterionType,
  messageID?: string
) {
  return new DurationCriterionOption(messageID ?? value, value);
}

function encodeRangeValue(
  modifier: CriterionModifierValue,
  value: { value: unknown; value2: unknown }
): unknown {
  if (
    modifier === CriterionModifier.Between ||
    modifier === CriterionModifier.NotBetween
  ) {
    return { value: value.value, value2: value.value2 };
  }
  return { value: value.value };
}

export class NumberCriterion extends ModifierCriterion<INumberValue> {
  constructor(type: ModifierCriterionOption) {
    super(type, { value: undefined, value2: undefined });
  }

  public cloneValues() {
    this.value = { ...this.value };
  }

  public get value(): INumberValue {
    return this._value;
  }

  public set value(newValue: number | INumberValue) {
    // backwards compatibility - if the decoded value is a bare number
    if (typeof newValue !== "object") {
      this._value = { value: newValue, value2: undefined };
    } else {
      this._value = newValue;
    }
  }

  public toCriterionInput() {
    return {
      modifier: this.modifier,
      value: this.value?.value ?? 0,
      value2: this.value?.value2,
    };
  }

  protected encodeValue(): unknown {
    return encodeRangeValue(this.modifier, this.value);
  }

  protected getLabelValue(_intl: Intl) {
    const { value, value2 } = this.value;
    if (
      this.modifier === CriterionModifier.Between ||
      this.modifier === CriterionModifier.NotBetween
    ) {
      return `${value}, ${value2 ?? 0}`;
    }
    return `${value}`;
  }

  public isValid(): boolean {
    if (
      this.modifier === CriterionModifier.IsNull ||
      this.modifier === CriterionModifier.NotNull
    ) {
      return true;
    }

    const { value, value2 } = this.value;
    if (value === undefined) {
      return false;
    }

    if (
      value2 === undefined &&
      (this.modifier === CriterionModifier.Between ||
        this.modifier === CriterionModifier.NotBetween)
    ) {
      return false;
    }

    return true;
  }
}

export class DurationCriterion extends NumberCriterion {
  protected getLabelValue(_intl: Intl) {
    const value = formatDuration(this.value.value ?? 0);
    const value2 = formatDuration(this.value.value2 ?? 0);
    if (
      this.modifier === CriterionModifier.Between ||
      this.modifier === CriterionModifier.NotBetween
    ) {
      return `${value}, ${value2}`;
    }
    return value;
  }
}

export class DateCriterionOption extends ModifierCriterionOption {
  constructor(messageID: string, value: CriterionType) {
    super({
      messageID,
      type: value,
      modifierOptions: [
        CriterionModifier.Equals,
        CriterionModifier.NotEquals,
        CriterionModifier.GreaterThan,
        CriterionModifier.LessThan,
        CriterionModifier.IsNull,
        CriterionModifier.NotNull,
        CriterionModifier.Between,
        CriterionModifier.NotBetween,
      ],
      defaultModifier: CriterionModifier.Equals,
      inputType: "text",
      makeCriterion: (o) => new DateCriterion(o as ModifierCriterionOption),
    });
  }
}

export function createDateCriterionOption(value: CriterionType) {
  return new DateCriterionOption(value, value);
}

export class DateCriterion extends ModifierCriterion<IDateValue> {
  constructor(type: ModifierCriterionOption) {
    super(type, { value: "", value2: undefined });
  }

  public cloneValues() {
    this.value = { ...this.value };
  }

  protected encodeValue(): unknown {
    return encodeRangeValue(this.modifier, this.value);
  }

  public toCriterionInput() {
    return {
      modifier: this.modifier,
      value: this.value?.value ?? "",
      value2: this.value?.value2,
    };
  }

  protected getLabelValue() {
    const { value } = this.value;
    return this.modifier === CriterionModifier.Between ||
      this.modifier === CriterionModifier.NotBetween
      ? `${value}, ${this.value.value2}`
      : `${value}`;
  }

  public isValid(): boolean {
    if (
      this.modifier === CriterionModifier.IsNull ||
      this.modifier === CriterionModifier.NotNull
    ) {
      return true;
    }

    const { value, value2 } = this.value;
    if (!value) {
      return false;
    }

    if (
      !value2 &&
      (this.modifier === CriterionModifier.Between ||
        this.modifier === CriterionModifier.NotBetween)
    ) {
      return false;
    }

    return true;
  }
}

export class UnsupportedCriterionOption extends StringCriterionOption {
  constructor(type: string) {
    super({
      messageID: "unsupported_criterion",
      type: type as CriterionType,
      makeCriterion: (o) =>
        new UnsupportedCriterion(o as ModifierCriterionOption),
    });
  }
}

export class UnsupportedCriterion extends StringCriterion {
  public getLabel(intl: Intl): string {
    const modifierString = ModifierCriterion.getModifierLabel(
      intl,
      this.modifier
    );
    let valueString = "";
    if (
      this.modifier !== CriterionModifier.IsNull &&
      this.modifier !== CriterionModifier.NotNull
    ) {
      valueString = this.getLabelValue(intl);
    }

    return intl.formatMessage(
      { id: "criterion_modifier.format_string" },
      {
        criterion: intl.formatMessage(
          { id: "criterion.unsupported" },
          { type: this.criterionOption.type }
        ),
        modifierString,
        valueString,
      }
    );
  }

  public applyToCriterionInput(): void {
    // The backend cannot honour a criterion this version does not know, so
    // sending it would be a filter the reader did not ask for.
  }
}
