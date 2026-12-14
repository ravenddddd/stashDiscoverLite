/**
 * Copied from Stash, ui/v2.5/src/components/List/Filters/SelectableFilter.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash and ./criterion; props are typed
 * plainly; `lodash.cloneDeep` is replaced by the criterion's own `clone()`
 * (the value is plain data); the hierarchical branch, the depth selector and
 * the "include sub-tags" candidate are gone — the catalog stores no entity
 * hierarchy. A selection is still included/excluded per list, and the
 * "(any)" / "(none)" / "(any of)" / "(only)" candidates mean what they mean
 * in Stash. `keyboardClickHandler` comes from the copied utils/keyboard, and
 * the hover cross is the outlined glyph, as upstream draws it. The library
 * cloud and its "not in library" sentence are the plugin's addition: the
 * catalog knows which rows are in the library, upstream has no such marker.
 *
 * The exclude label is Stash's own message (`actions.exclude_lowercase`),
 * as upstream renders it. The valued rows at the bottom are the same markup without the library
 * cloud, the exclude button or the modifier flag: the plugin's state filter
 * is include-only and an entity state has no library presence. A `leading`
 * glyph is drawn after the include icon, which Stash's rows do not have (the
 * plugin's valued criteria do).
 */
import {
  Button,
  faCheckCircle,
  faMinus,
  faPlus,
  faTimesCircle,
  faTimesCircleRegular,
  Icon,
  React,
  useDebounce,
  useFocus,
  useIntl,
} from "../../../stash";
import { ClearableInput } from "../../Shared/ClearableInput";
import type { ObjectsCriterion } from "../../../models/list-filter/criteria/criterion";
import type { ILabeledId } from "../../../models/list-filter/types";
import { t } from "@/lib/i18n";
import { faCloud } from "../../../stash";
import { CriterionModifier } from "../../../models/list-filter/types";
import { keyboardClickHandler } from "../../../utils/keyboard";
import { MODIFIER_VALUE_KEYS } from "./LabeledIdFilter";

function isTouch(): boolean {
  try {
    return !!window.matchMedia?.("(hover: none) and (pointer: coarse)").matches;
  } catch {
    return false;
  }
}

type SpecialValue = "any" | "none" | "any_of" | "only";

function modifierValueToModifier(key: SpecialValue): CriterionModifier {
  switch (key) {
    case "any":
      return CriterionModifier.NotNull;
    case "none":
      return CriterionModifier.IsNull;
    case "any_of":
      return CriterionModifier.Includes;
    case "only":
      return CriterionModifier.Equals;
  }
}

function SelectedItem(props: {
  label: string;
  excluded?: boolean;
  inLibrary?: boolean;
  onClick: () => void;
  modifier?: boolean;
}): unknown {
  const [hovered, setHovered] = React.useState(false);
  const excluded = props.excluded === true;
  const iconClassName = excluded ? "exclude-icon" : "include-button";
  const labelClassName = excluded
    ? "excluded-object-label"
    : "selected-object-label";

  return (
    <li
      className={`selected-object${props.modifier ? " modifier-object" : ""}`}
    >
      <a
        onClick={() => props.onClick()}
        onKeyDown={keyboardClickHandler(() => props.onClick())}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        tabIndex={0}
      >
        <div>
          <Icon
            className={`fa-fw ${iconClassName}`}
            icon={
              hovered
                ? faTimesCircleRegular
                : excluded
                  ? faTimesCircle
                  : faCheckCircle
            }
          />
          <Icon
            className={`sdl-cloud${
              props.inLibrary === false ? "" : " sdl-cloud-empty"
            }`}
            icon={faCloud}
            title={
              props.inLibrary === false ? t("sdl.filter.library.missing") : ""
            }
          />
          <span className={labelClassName}>{props.label}</span>
        </div>
        <div />
      </a>
    </li>
  );
}

function UnselectedItem(props: {
  onSelect: (exclude: boolean) => void;
  label: string;
  inLibrary?: boolean;
  canExclude: boolean;
  modifier?: boolean;
}): unknown {
  return (
    <li
      className={`unselected-object${props.modifier ? " modifier-object" : ""}`}
    >
      <a
        onClick={() => props.onSelect(false)}
        onKeyDown={keyboardClickHandler(() => props.onSelect(false))}
        tabIndex={0}
      >
        <div>
          <Icon className="fa-fw include-button" icon={faPlus} />
          <Icon
            className={`sdl-cloud${
              props.inLibrary === false ? "" : " sdl-cloud-empty"
            }`}
            icon={faCloud}
            title={
              props.inLibrary === false ? t("sdl.filter.library.missing") : ""
            }
          />
          <span className="unselected-object-label">{props.label}</span>
        </div>
        <div>
          {props.canExclude ? (
            <Button
              onClick={(event: { stopPropagation(): void }) => {
                event.stopPropagation();
                props.onSelect(true);
              }}
              onKeyDown={(event: { stopPropagation(): void }) =>
                event.stopPropagation()
              }
              className="minimal exclude-button"
            >
              <span className="exclude-button-text">
                {t("native.actions.exclude_lowercase")}
              </span>
              <Icon className="fa-fw exclude-icon" icon={faMinus} />
            </Button>
          ) : null}
        </div>
      </a>
    </li>
  );
}

/** A chosen value, in the same dialog row markup. */
export function ValuedSelectedItem(props: {
  label: string;
  /** The value's glyph. */
  leading?: unknown;
  onClick: () => void;
}): unknown {
  const [hovered, setHovered] = React.useState(false);

  return (
    <li className="selected-object">
      <a
        onClick={() => props.onClick()}
        onKeyDown={keyboardClickHandler(() => props.onClick())}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        tabIndex={0}
      >
        <div>
          <Icon
            className="fa-fw include-button"
            icon={hovered ? faTimesCircleRegular : faCheckCircle}
          />
          {props.leading ? (
            <Icon className="fa-fw sdl-filter-leading" icon={props.leading} />
          ) : null}
          <span className="selected-object-label">{props.label}</span>
        </div>
        <div />
      </a>
    </li>
  );
}

/** A value not chosen yet, in the same dialog row markup. */
export function ValuedUnselectedItem(props: {
  label: string;
  /** The value's glyph. */
  leading?: unknown;
  onClick: () => void;
}): unknown {
  return (
    <li className="unselected-object">
      <a
        onClick={() => props.onClick()}
        onKeyDown={keyboardClickHandler(() => props.onClick())}
        tabIndex={0}
      >
        <div>
          <Icon className="fa-fw include-button" icon={faPlus} />
          {props.leading ? (
            <Icon className="fa-fw sdl-filter-leading" icon={props.leading} />
          ) : null}
          <span className="unselected-object-label">{props.label}</span>
        </div>
        <div />
      </a>
    </li>
  );
}

export interface ISelectableFilterProps {
  query: string;
  onQueryChange: (query: string) => void;
  modifier: CriterionModifier;
  showModifierValues: boolean;
  inputFocus: [{ current: HTMLInputElement | null }, () => void];
  canExclude: boolean;
  queryResults: ILabeledId[];
  selected: ILabeledId[];
  excluded: ILabeledId[];
  onSelect: (value: ILabeledId, exclude: boolean) => void;
  onUnselect: (value: ILabeledId) => void;
  onSetModifier: (modifier: CriterionModifier) => void;
  singleValue?: boolean;
}

export function SelectableFilter(props: ISelectableFilterProps): unknown {
  const intl = useIntl();

  const objects = React.useMemo(() => {
    if (
      props.modifier === CriterionModifier.IsNull ||
      props.modifier === CriterionModifier.NotNull
    ) {
      return [];
    }
    return props.queryResults.filter(
      (result) =>
        props.selected.find((s) => s.id === result.id) === undefined &&
        props.excluded.find((s) => s.id === result.id) === undefined
    );
  }, [props.modifier, props.queryResults, props.selected, props.excluded]);

  const includingOnly = props.modifier === CriterionModifier.Equals;
  const excludingOnly =
    props.modifier === CriterionModifier.Excludes ||
    props.modifier === CriterionModifier.NotEquals;

  const modifierValues = React.useMemo(
    () => ({
      any: props.modifier === CriterionModifier.NotNull,
      none: props.modifier === CriterionModifier.IsNull,
      any_of:
        !props.singleValue && props.modifier === CriterionModifier.Includes,
      only: !props.singleValue && props.modifier === CriterionModifier.Equals,
    }),
    [props.modifier, props.singleValue]
  );

  const defaultModifier = props.singleValue
    ? CriterionModifier.Includes
    : CriterionModifier.IncludesAll;

  const availableModifierValues = React.useMemo(
    () => ({
      any:
        props.modifier === defaultModifier &&
        props.selected.length === 0 &&
        props.excluded.length === 0,
      none:
        props.modifier === defaultModifier &&
        props.selected.length === 0 &&
        props.excluded.length === 0,
      any_of:
        !props.singleValue &&
        props.modifier === defaultModifier &&
        props.selected.length > 1,
      only:
        !props.singleValue &&
        props.modifier === defaultModifier &&
        props.selected.length > 0 &&
        props.excluded.length === 0,
    }),
    [
      props.singleValue,
      defaultModifier,
      props.modifier,
      props.selected,
      props.excluded,
    ]
  );

  function onEnter(): void {
    if (objects.length === 1) props.onSelect(objects[0]!, false);
  }

  function label(key: string): string {
    return `(${intl.formatMessage({ id: MODIFIER_VALUE_KEYS[key as SpecialValue] })})`;
  }

  return (
    <div className="selectable-filter">
      <ClearableInput
        focus={props.inputFocus}
        value={props.query}
        setValue={(value: string) => props.onQueryChange(value)}
        onEnter={onEnter}
        placeholder={`${intl.formatMessage({ id: "actions.search" })}…`}
      />
      <ul>
        {Object.entries(modifierValues).map(([key, value]) =>
          value ? (
            <SelectedItem
              key={key}
              onClick={() => props.onSetModifier(defaultModifier)}
              label={label(key)}
              modifier
            />
          ) : null
        )}
        {props.selected.map((item) => (
          <SelectedItem
            key={item.id}
            label={item.label}
            inLibrary={item.inLibrary}
            excluded={excludingOnly}
            onClick={() => props.onUnselect(item)}
          />
        ))}
        {props.excluded.map((item) => (
          <li key={item.id} className="excluded-object">
            <SelectedItem
              label={item.label}
              excluded
              onClick={() => props.onUnselect(item)}
            />
          </li>
        ))}
        {props.showModifierValues
          ? Object.entries(availableModifierValues).map(([key, value]) =>
              value ? (
                <UnselectedItem
                  key={key}
                  onSelect={() =>
                    props.onSetModifier(
                      modifierValueToModifier(key as SpecialValue)
                    )
                  }
                  label={label(key)}
                  canExclude={false}
                  modifier
                />
              ) : null
            )
          : null}
        {objects.map((item) => (
          <UnselectedItem
            key={item.id}
            onSelect={(exclude) => props.onSelect(item, exclude)}
            label={item.label}
            inLibrary={item.inLibrary}
            canExclude={props.canExclude && !includingOnly && !excludingOnly}
          />
        ))}
      </ul>
    </div>
  );
}

export function ObjectsFilter(props: {
  criterion: ObjectsCriterion;
  setCriterion: (criterion: ObjectsCriterion) => void;
  useResults: (query: string) => { results: ILabeledId[]; loading: boolean };
  singleValue?: boolean;
}): unknown {
  const [query, setQuery] = React.useState("");
  const [displayQuery, setDisplayQuery] = React.useState(query);

  const debouncedSetQuery = useDebounce(setQuery, 250);
  const onQueryChange = React.useCallback(
    (input: string) => {
      setDisplayQuery(input);
      debouncedSetQuery(input);
    },
    [debouncedSetQuery]
  );

  const [queryResults, setQueryResults] = React.useState<ILabeledId[]>([]);
  const { results, loading } = props.useResults(query);
  React.useEffect(() => {
    if (!loading) setQueryResults(results);
  }, [results, loading]);

  const inputFocus = useFocus();
  const setInputFocus = inputFocus[1];

  function onSelect(value: ILabeledId, exclude: boolean): void {
    const next = props.criterion.clone() as ObjectsCriterion;
    if (exclude) {
      next.value.excluded = [...(next.value.excluded ?? []), value];
    } else {
      next.value.items = [...next.value.items, value];
    }
    props.setCriterion(next);

    debouncedSetQuery.cancel();
    setQuery("");
    setDisplayQuery("");
    if (!isTouch()) setInputFocus();
  }

  function onUnselect(value: ILabeledId): void {
    const next = props.criterion.clone() as ObjectsCriterion;
    next.value.items = next.value.items.filter((item) => item.id !== value.id);
    next.value.excluded = (next.value.excluded ?? []).filter(
      (item) => item.id !== value.id
    );
    props.setCriterion(next);
    setInputFocus();
  }

  function onSetModifier(modifier: CriterionModifier): void {
    const next = props.criterion.clone() as ObjectsCriterion;
    next.modifier = modifier;
    props.setCriterion(next);
  }

  const sortedSelected = React.useMemo(() => {
    const items = props.criterion.value.items.slice();
    items.sort((a, b) => a.label.localeCompare(b.label));
    return items;
  }, [props.criterion]);

  const sortedExcluded = React.useMemo(() => {
    const items = (props.criterion.value.excluded ?? []).slice();
    items.sort((a, b) => a.label.localeCompare(b.label));
    return items;
  }, [props.criterion]);

  // if excludes is not a valid modifier option then `value.excluded` is used
  const canExclude =
    props.criterion
      .modifierCriterionOption()
      .modifierOptions.find((m) => m === CriterionModifier.Excludes) ===
    undefined;

  return (
    <SelectableFilter
      query={displayQuery}
      onQueryChange={onQueryChange}
      modifier={props.criterion.modifier}
      showModifierValues={!query}
      inputFocus={inputFocus}
      canExclude={canExclude}
      selected={sortedSelected}
      queryResults={queryResults}
      onSelect={onSelect}
      onUnselect={onUnselect}
      excluded={sortedExcluded}
      onSetModifier={onSetModifier}
      singleValue={props.singleValue}
    />
  );
}
