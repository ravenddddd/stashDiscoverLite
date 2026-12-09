/**
 * Copied from Stash, ui/v2.5/src/components/List/Filters/SidebarAgeFilter.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash, ../DoubleRangeInput and the local
 * criterion types; props are typed plainly; the option is required because
 * the performer model owns it; the title falls back to the criterion's own
 * name, which is how the plugin's sidebar drew it; the inputs resync whenever
 * the criterion's bounds change, where upstream resets only when it appears.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
import {
  criterionName,
  type CriterionOption,
  NumberCriterion,
} from "../../../models/list-filter/criteria/criterion";
import type { ListFilterModel } from "../../../models/list-filter/filter";
import { SidebarListFilter, type Option } from "./SidebarListFilter";
import { CriterionModifier } from "../../../models/list-filter/types";
import { DoubleRangeInput } from "../../Shared/DoubleRangeInput";
import { React, useDebounce, useIntl } from "../../../stash";

const AGE_PRESETS = [
  { id: "18-25", label: "18-25", min: 18, max: 25 },
  { id: "25-35", label: "25-35", min: 25, max: 35 },
  { id: "35-45", label: "35-45", min: 35, max: 45 },
  { id: "45-60", label: "45-60", min: 45, max: 60 },
  { id: "60+", label: "60+", min: 60, max: null },
];

const MAX_AGE = 60;
const MAX_LABEL = "60+";

export function SidebarAgeFilter(props: {
  option: CriterionOption;
  title?: unknown;
  sectionID?: string;
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
}): unknown {
  const intl = useIntl();
  const option = props.option;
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

  // The criterion can change without this control: the dialog, a chip's X,
  // or another surface. Resync whenever its values change, not only when it
  // disappears, or the next drag writes the stale range back.
  React.useEffect(() => {
    setSliderMin(currentMin);
    setSliderMax(currentMax);
    setMinInput(currentMin.toString());
    setMaxInput(currentMax >= MAX_AGE ? MAX_LABEL : currentMax.toString());
  }, [currentMin, currentMax]);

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
      title={props.title ?? criterionName(intl, option)}
      candidates={options}
      onSelect={onSelectPreset}
      onUnselect={onUnselectPreset}
      selected={selected}
      singleValue
      preCandidates={selectedPreset === null ? customSlider : undefined}
      preSelected={
        selectedPreset === "custom" || selectedPreset ? customSlider : undefined
      }
      sectionID={props.sectionID ?? "age"}
    />
  );
}
