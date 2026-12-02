// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * The performer sidebar's sections, drawn the way native Stash draws them.
 *
 * Status is the injected state filter's own row list (`ChosenRows` and
 * `CandidateRows`), favourite is the native `SidebarBooleanFilter`'s two
 * rows, and age is the native `SidebarAgeFilter`'s presets and double-range
 * slider. Each section reads and writes the same `ListFilterModel` the dialog
 * edits, so a change made in one place is the change made in the other.
 */
import {
  BooleanCriterion,
  criterionName,
  type CriterionOption,
  type ModifierCriterionOption,
  NumberCriterion,
} from "@/native/filter/criterion";
import type { ListFilterModel } from "@/native/filter/filter";
import {
  SidebarListFilter,
  type Option,
} from "@/native/filter/SidebarListFilter";
import { CriterionModifier } from "@/native/filter/types";
import { DoubleRangeInput } from "@/native/DoubleRangeInput";
import { SidebarSection } from "@/native/Sidebar";
import {
  faCalendarCheck,
  faCalendarXmark,
  faSatelliteDish,
  Icon,
  React,
  useDebounce,
  useIntl,
} from "@/native/stash";
import { STATE_LOOK } from "@/ui/state-filter-button";
import { t } from "@/lib/i18n";
import { CandidateRows, ChosenRows } from "@/features/entity/state-chooser";
import type { StateSelection } from "@/features/entity/state-filter-model";
import {
  multiValuesOf,
  PerformerListFilterOptions,
  setMultiValues,
  StatusCriterion,
} from "../data/performer-filter";

const EMPTY_SELECTION: StateSelection = {
  modifier: "",
  included: [],
  excluded: [],
};

function optionOf(type: string): CriterionOption {
  const option = PerformerListFilterOptions.criterionOptions.find(
    (candidate) => candidate.type === type
  );
  if (!option) throw new Error(`performers filter has no ${type} criterion`);
  return option;
}

/** The state field's section: the injected filter's rows, in the sidebar. */
export function StatusSection(props: {
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
}): unknown {
  const criterion = props.filter.criteriaFor("status")[0] as
    | StatusCriterion
    | undefined;
  const selection = criterion?.selection ?? EMPTY_SELECTION;

  function onChange(next: StateSelection): void {
    const current = props.filter.criteriaFor("status")[0] as
      | StatusCriterion
      | undefined;
    if (
      !next.modifier &&
      next.included.length === 0 &&
      next.excluded.length === 0
    ) {
      props.setFilter(props.filter.removeCriterion("status"));
      return;
    }
    const target = current
      ? (current.clone() as StatusCriterion)
      : (props.filter.makeCriterion("status") as StatusCriterion);
    target.selection = next;
    props.setFilter(props.filter.replaceCriteria("status", [target]));
  }

  return (
    <SidebarSection
      className="sidebar-list-filter"
      sectionID="status"
      text={
        <>
          <span>{t("state.heading")}</span>
          <Icon className="sdl-sidebar-mark" icon={faSatelliteDish} />
        </>
      }
      outsideCollapse={<ChosenRows selection={selection} onChange={onChange} />}
    >
      <div className="queryable-candidate-list">
        <CandidateRows selection={selection} onChange={onChange} />
      </div>
    </SidebarSection>
  );
}

/** A multi-value scene-set criterion: released/upcoming or scene state. */
function MultiOptionSection(props: {
  type: "released" | "scene_state";
  sectionID: string;
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
}): unknown {
  const intl = useIntl();
  const option = optionOf(props.type);
  const values = new Set(multiValuesOf(props.filter, props.type));
  const labels = option.optionLabels ?? {};
  const all = ((option as ModifierCriterionOption).options ?? []) as string[];
  const leadingOf = (value: string): unknown =>
    props.type === "released"
      ? value === "released"
        ? faCalendarCheck
        : faCalendarXmark
      : STATE_LOOK[value as keyof typeof STATE_LOOK].icon;
  const toOption = (value: string): Option => ({
    id: value,
    label: labels[value] ? t(labels[value]) : value,
    leading: leadingOf(value),
  });

  function write(next: string[]): void {
    props.setFilter(setMultiValues(props.filter, props.type, next));
  }

  return (
    <SidebarListFilter
      title={
        <>
          <span>{criterionName(intl, option)}</span>
          <Icon className="sdl-sidebar-mark" icon={faSatelliteDish} />
        </>
      }
      selected={all.filter((value) => values.has(value)).map(toOption)}
      candidates={all.filter((value) => !values.has(value)).map(toOption)}
      singleValue
      onSelect={(item) => write([...values, item.id])}
      onUnselect={(item) =>
        write([...values].filter((value) => value !== item.id))
      }
      sectionID={props.sectionID}
    />
  );
}

export function ReleasedSection(props: {
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
}): unknown {
  return <MultiOptionSection type="released" sectionID="released" {...props} />;
}

export function SceneStateSection(props: {
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
}): unknown {
  return (
    <MultiOptionSection type="scene_state" sectionID="scene_state" {...props} />
  );
}

/** The favourite field's section: native `SidebarBooleanFilter`. */
export function FavouriteSection(props: {
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
}): unknown {
  const intl = useIntl();
  const option = optionOf("filter_favorites");
  const criterion = props.filter.criteriaFor(option.type)[0] as
    | BooleanCriterion
    | undefined;

  const trueOption: Option = {
    id: "true",
    label: intl.formatMessage({ id: "true" }),
  };
  const falseOption: Option = {
    id: "false",
    label: intl.formatMessage({ id: "false" }),
  };
  const selected =
    criterion?.value === "true"
      ? [trueOption]
      : criterion?.value === "false"
        ? [falseOption]
        : [];
  const candidates = [trueOption, falseOption].filter(
    (option) => !selected.some((one) => one.id === option.id)
  );

  function onSelect(item: Option): void {
    const next = criterion
      ? criterion.clone()
      : (option.makeCriterion() as BooleanCriterion);
    next.value = item.id;
    props.setFilter(props.filter.replaceCriteria(option.type, [next]));
  }

  function onUnselect(): void {
    props.setFilter(props.filter.removeCriterion(option.type));
  }

  return (
    <SidebarListFilter
      title={criterionName(intl, option)}
      selected={selected}
      candidates={candidates}
      singleValue
      onSelect={onSelect}
      onUnselect={onUnselect}
      sectionID="favourite"
    />
  );
}

const AGE_PRESETS = [
  { id: "18-25", label: "18-25", min: 18, max: 25 },
  { id: "25-35", label: "25-35", min: 25, max: 35 },
  { id: "35-45", label: "35-45", min: 35, max: 45 },
  { id: "45-60", label: "45-60", min: 45, max: 60 },
  { id: "60+", label: "60+", min: 60, max: null },
];

const MAX_AGE = 60;
const MAX_LABEL = "60+";

/** The age field's section: native `SidebarAgeFilter`. */
export function AgeSection(props: {
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
}): unknown {
  const intl = useIntl();
  const option = optionOf("age");
  const criteria = props.filter.criteriaFor(option.type) as NumberCriterion[];
  const criterion = criteria.length > 0 ? criteria[0] : null;

  const currentMin = criterion?.value?.value ?? 18;
  const currentMax = criterion?.value?.value2 ?? MAX_AGE;

  const [sliderMin, setSliderMin] = React.useState(currentMin);
  const [sliderMax, setSliderMax] = React.useState(currentMax);
  const [minInput, setMinInput] = React.useState(currentMin.toString());
  const [maxInput, setMaxInput] = React.useState(
    currentMax >= MAX_AGE ? MAX_LABEL : currentMax.toString()
  );

  React.useEffect(() => {
    if (!criterion) {
      setSliderMin(18);
      setSliderMax(MAX_AGE);
      setMinInput("18");
      setMaxInput(MAX_LABEL);
    }
  }, [criterion]);

  const selectedPreset = React.useMemo(() => {
    if (!criterion) return null;
    const value = criterion.value;
    for (const preset of AGE_PRESETS) {
      if (preset.max === null) {
        if (
          criterion.modifier === CriterionModifier.GreaterThan &&
          value.value === preset.min
        ) {
          return preset.id;
        }
      } else if (
        criterion.modifier === CriterionModifier.Between &&
        value.value === preset.min &&
        value.value2 === preset.max
      ) {
        return preset.id;
      }
    }
    if (
      criterion.modifier === CriterionModifier.Between ||
      criterion.modifier === CriterionModifier.GreaterThan
    ) {
      return "custom";
    }
    return null;
  }, [criterion]);

  const options: Option[] = React.useMemo(
    () =>
      AGE_PRESETS.map((preset) => ({
        id: preset.id,
        label: preset.label,
        className: "age-preset",
      })),
    []
  );

  const selected: Option[] = React.useMemo(() => {
    if (!selectedPreset || selectedPreset === "custom") return [];
    const preset = AGE_PRESETS.find((one) => one.id === selectedPreset);
    return preset
      ? [{ id: preset.id, label: preset.label, className: "age-preset" }]
      : [];
  }, [selectedPreset]);

  function onSelectPreset(item: Option): void {
    const preset = AGE_PRESETS.find((one) => one.id === item.id);
    if (!preset) return;

    setSliderMin(preset.min);
    setSliderMax(preset.max ?? MAX_AGE);
    setMinInput(preset.min.toString());
    setMaxInput(preset.max === null ? MAX_LABEL : preset.max.toString());

    const current = props.filter.criteriaFor(option.type) as NumberCriterion[];
    const existing = current.length > 0 ? current[0] : null;
    const next = existing
      ? existing.clone()
      : (option.makeCriterion() as NumberCriterion);
    if (preset.max === null) {
      next.modifier = CriterionModifier.GreaterThan;
      next.value.value = preset.min;
      next.value.value2 = undefined;
    } else {
      next.modifier = CriterionModifier.Between;
      next.value.value = preset.min;
      next.value.value2 = preset.max;
    }
    props.setFilter(props.filter.replaceCriteria(option.type, [next]));
  }

  function onUnselectPreset(): void {
    setSliderMin(18);
    setSliderMax(MAX_AGE);
    setMinInput("18");
    setMaxInput(MAX_LABEL);
    props.setFilter(props.filter.removeCriterion(option.type));
  }

  function parseAgeInput(input: string): number | null {
    const trimmed = input.trim().toLowerCase();
    if (trimmed === "max" || trimmed === MAX_LABEL.toLowerCase()) {
      return MAX_AGE;
    }
    const age = parseInt(trimmed, 10);
    if (Number.isNaN(age) || age < 18 || age > MAX_AGE) return null;
    return age;
  }

  function updateFilter(min: number, max: number): void {
    if (min === 18 && max >= MAX_AGE) {
      props.setFilter(props.filter.removeCriterion(option.type));
      return;
    }
    const current = props.filter.criteriaFor(option.type) as NumberCriterion[];
    const existing = current.length > 0 ? current[0] : null;
    const next = existing
      ? existing.clone()
      : (option.makeCriterion() as NumberCriterion);
    if (max >= MAX_AGE) {
      next.modifier = CriterionModifier.GreaterThan;
      next.value.value = min;
      next.value.value2 = undefined;
    } else {
      next.modifier = CriterionModifier.Between;
      next.value.value = min;
      next.value.value2 = max;
    }
    props.setFilter(props.filter.replaceCriteria(option.type, [next]));
  }

  const debounceUpdateFilter = useDebounce(updateFilter, 300);

  function handleSliderChange(min: number, max: number): void {
    setSliderMin(min);
    setSliderMax(max);
    setMinInput(min.toString());
    setMaxInput(max >= MAX_AGE ? MAX_LABEL : max.toString());
    debounceUpdateFilter(min, max);
  }

  function handleMinInputBlur(): void {
    const parsed = parseAgeInput(minInput);
    if (parsed !== null && parsed >= 18 && parsed < sliderMax) {
      handleSliderChange(parsed, sliderMax);
    } else {
      setMinInput(sliderMin.toString());
    }
  }

  function handleMaxInputBlur(): void {
    const parsed = parseAgeInput(maxInput);
    if (parsed !== null && parsed > sliderMin && parsed <= MAX_AGE) {
      handleSliderChange(sliderMin, parsed);
    } else {
      setMaxInput(sliderMax >= MAX_AGE ? MAX_LABEL : sliderMax.toString());
    }
  }

  const customSlider = (
    <div className="age-slider-container">
      <DoubleRangeInput
        min={18}
        max={MAX_AGE}
        value={[sliderMin, sliderMax]}
        onChange={([min, max]) => handleSliderChange(min, max)}
        minInput={
          <input
            type="text"
            className="age-label-input"
            value={minInput}
            onChange={(event: { target: { value: string } }) =>
              setMinInput(event.target.value)
            }
            onBlur={handleMinInputBlur}
            onKeyDown={(event: {
              key: string;
              currentTarget: { blur(): void };
            }) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
            placeholder="18"
          />
        }
        maxInput={
          <input
            type="text"
            className="age-label-input"
            value={maxInput}
            onChange={(event: { target: { value: string } }) =>
              setMaxInput(event.target.value)
            }
            onBlur={handleMaxInputBlur}
            onKeyDown={(event: {
              key: string;
              currentTarget: { blur(): void };
            }) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
            placeholder={MAX_LABEL}
          />
        }
      />
    </div>
  );

  return (
    <SidebarListFilter
      title={criterionName(intl, option)}
      candidates={options}
      onSelect={onSelectPreset}
      onUnselect={onUnselectPreset}
      selected={selected}
      singleValue
      preCandidates={selectedPreset === null ? customSlider : undefined}
      preSelected={
        selectedPreset === "custom" || selectedPreset ? customSlider : undefined
      }
      sectionID="age"
    />
  );
}
