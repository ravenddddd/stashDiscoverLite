/**
 * Copied from Stash, ui/v2.5/src/components/List/Filters/SidebarDurationFilter.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash, ../DoubleRangeInput and the local filter
 * types; props are typed plainly; `TextUtils.secondsAsTimeString` is ported
 * beside the other TextUtils formatters in `lib/format` as the same spelling;
 * `option` defaults to the model's own duration option because the scene option
 * table creates it without exporting a named singleton; the title defaults to
 * the ported `FormattedMessage`; the inputs resync whenever the criterion's
 * bounds change, where upstream resets only when it appears.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
import { FormattedMessage, React, useDebounce } from "../../../stash";
import { DoubleRangeInput } from "../../Shared/DoubleRangeInput";
import {
  type CriterionOption,
  DurationCriterion,
} from "../../../models/list-filter/criteria/criterion";
import type { ListFilterModel } from "../../../models/list-filter/filter";
import { SidebarListFilter, type Option } from "./SidebarListFilter";
import { CriterionModifier } from "../../../models/list-filter/types";
import { secondsAsTimeString } from "@/lib/format";

/** Duration presets, the same bands Stash's sidebar offers. */
const DURATION_PRESETS = [
  { id: "0-5", label: "0-5 min", min: 0, max: 300 },
  { id: "5-10", label: "5-10 min", min: 300, max: 600 },
  { id: "10-20", label: "10-20 min", min: 600, max: 1200 },
  { id: "20-40", label: "20-40 min", min: 1200, max: 2400 },
  { id: "40+", label: "40+ min", min: 2400, max: null },
];

/** The slider's range: Stash draws 0-2 hours in five-minute steps. */
const MAX_DURATION = 7200;
const MAX_LABEL = "2+ hrs";
const DURATION_STEPS = [
  0, 120, 300, 600, 900, 1200, 1500, 1800, 2100, 2400, 2700, 3000, 3300, 3600,
  3900, 4200, 4500, 4800, 5100, 5400, 5700, 6000, 6300, 6600, 6900, 7200,
];

/** The nearest step the slider may land on. */
function snapToStep(value: number): number {
  if (value <= 0) return 0;
  if (value >= MAX_DURATION) return MAX_DURATION;
  let closest = DURATION_STEPS[0] ?? 0;
  let minDiff = Math.abs(value - closest);
  for (const step of DURATION_STEPS) {
    const diff = Math.abs(value - step);
    if (diff < minDiff) {
      minDiff = diff;
      closest = step;
    }
  }
  return closest;
}

/**
 * The duration band the way Stash draws it: presets, plus a two-thumb slider
 * over the whole range for a band of the reader's own. Values are seconds,
 * the unit the stored `duration` column uses; the inputs also take `10`
 * (minutes), `1:30` or `1:30:00`.
 */
export function SidebarDurationFilter(props: {
  option?: CriterionOption;
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
  title?: unknown;
  sectionID?: string;
}): unknown {
  const option =
    props.option ??
    props.filter.options.criterionOptions.find(
      (candidate) => candidate.type === "duration"
    );
  const criterion: DurationCriterion | undefined = option
    ? (props.filter.criteriaFor(option.type)[0] as
        | DurationCriterion
        | undefined)
    : undefined;

  const currentMin = criterion?.value?.value ?? 0;
  const currentMax = criterion?.value?.value2 ?? MAX_DURATION;

  const [sliderMin, setSliderMin] = React.useState(currentMin);
  const [sliderMax, setSliderMax] = React.useState(currentMax);
  const [minInput, setMinInput] = React.useState(
    currentMin === 0 ? "0m" : secondsAsTimeString(currentMin)
  );
  const [maxInput, setMaxInput] = React.useState(
    currentMax >= MAX_DURATION ? MAX_LABEL : secondsAsTimeString(currentMax)
  );

  // The criterion can change without this control: the dialog, a chip's X,
  // or another surface. Resync whenever its values change, not only when it
  // disappears, or the next drag writes the stale range back.
  React.useEffect(() => {
    setSliderMin(currentMin);
    setSliderMax(currentMax);
    setMinInput(currentMin === 0 ? "0m" : secondsAsTimeString(currentMin));
    setMaxInput(
      currentMax >= MAX_DURATION ? MAX_LABEL : secondsAsTimeString(currentMax)
    );
  }, [currentMin, currentMax]);

  const resolved = option;

  const selectedPreset = (() => {
    if (!criterion) return null;
    for (const preset of DURATION_PRESETS) {
      if (preset.max === null) {
        if (
          criterion.modifier === CriterionModifier.GreaterThan &&
          criterion.value.value === preset.min
        ) {
          return preset.id;
        }
      } else if (
        criterion.modifier === CriterionModifier.Between &&
        criterion.value.value === preset.min &&
        criterion.value.value2 === preset.max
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
  })();

  const selected: Option[] = (() => {
    if (!selectedPreset || selectedPreset === "custom") return [];
    const preset = DURATION_PRESETS.find((one) => one.id === selectedPreset);
    return preset
      ? [{ id: preset.id, label: preset.label, className: "duration-preset" }]
      : [];
  })();

  const candidates: Option[] = DURATION_PRESETS.map((preset) => ({
    id: preset.id,
    label: preset.label,
    className: "duration-preset",
  }));

  function onSelectPreset(item: Option): void {
    if (!resolved) return;
    const preset = DURATION_PRESETS.find((one) => one.id === item.id);
    if (!preset) return;
    const next = (criterion?.clone() ??
      resolved.makeCriterion()) as DurationCriterion;
    if (preset.max === null) {
      next.modifier = CriterionModifier.GreaterThan;
      next.value.value = preset.min;
      next.value.value2 = undefined;
    } else {
      next.modifier = CriterionModifier.Between;
      next.value.value = preset.min;
      next.value.value2 = preset.max;
    }
    setSliderMin(preset.min);
    setSliderMax(preset.max ?? MAX_DURATION);
    setMinInput(preset.min === 0 ? "0m" : secondsAsTimeString(preset.min));
    setMaxInput(
      preset.max === null ? MAX_LABEL : secondsAsTimeString(preset.max)
    );
    props.setFilter(props.filter.replaceCriteria(resolved.type, [next]));
  }

  function onUnselect(): void {
    if (!resolved) return;
    setSliderMin(0);
    setSliderMax(MAX_DURATION);
    setMinInput("0m");
    setMaxInput(MAX_LABEL);
    props.setFilter(props.filter.removeCriterion(resolved.type));
  }

  function parseTimeInput(input: string): number | null {
    const trimmed = input.trim().toLowerCase();
    if (trimmed === "max" || trimmed === MAX_LABEL.toLowerCase()) {
      return MAX_DURATION;
    }
    if (trimmed.indexOf(":") === -1) {
      const minutesOnly = parseFloat(trimmed);
      return Number.isNaN(minutesOnly) ? null : Math.round(minutesOnly * 60);
    }
    const parts = trimmed.split(":").map((part) => parseInt(part, 10));
    if (parts.some(Number.isNaN)) return null;
    const first = parts[0] ?? 0;
    const second = parts[1] ?? 0;
    const third = parts[2] ?? 0;
    if (parts.length === 2) return first * 60 + second;
    if (parts.length === 3) return first * 3600 + second * 60 + third;
    return null;
  }

  function updateFilter(min: number, max: number): void {
    if (!resolved) return;
    // The whole range is no filter at all.
    if (min === 0 && max >= MAX_DURATION) {
      props.setFilter(props.filter.removeCriterion(resolved.type));
      return;
    }
    const next = (criterion?.clone() ??
      resolved.makeCriterion()) as DurationCriterion;
    if (max >= MAX_DURATION) {
      next.modifier = CriterionModifier.GreaterThan;
      next.value.value = min;
      next.value.value2 = undefined;
    } else {
      next.modifier = CriterionModifier.Between;
      next.value.value = min;
      next.value.value2 = max;
    }
    props.setFilter(props.filter.replaceCriteria(resolved.type, [next]));
  }

  const debounceUpdateFilter = useDebounce(updateFilter, 300);

  function handleSliderChange(min: number, max: number): void {
    if (min < 0 || max > MAX_DURATION || min >= max) return;
    setSliderMin(min);
    setSliderMax(max);
    setMinInput(min === 0 ? "0m" : secondsAsTimeString(min));
    setMaxInput(max >= MAX_DURATION ? MAX_LABEL : secondsAsTimeString(max));
    debounceUpdateFilter(min, max);
  }

  function handleMinInputBlur(): void {
    const parsed = parseTimeInput(minInput);
    if (parsed !== null && parsed >= 0 && parsed < sliderMax) {
      handleSliderChange(parsed, sliderMax);
    } else {
      setMinInput(sliderMin === 0 ? "0m" : secondsAsTimeString(sliderMin));
    }
  }

  function handleMaxInputBlur(): void {
    const parsed = parseTimeInput(maxInput);
    if (parsed !== null && parsed > sliderMin && parsed <= MAX_DURATION) {
      handleSliderChange(sliderMin, parsed);
    } else {
      setMaxInput(
        sliderMax >= MAX_DURATION ? MAX_LABEL : secondsAsTimeString(sliderMax)
      );
    }
  }

  const customSlider = (
    <DoubleRangeInput
      className="duration-slider"
      minInput={
        <input
          type="text"
          className="duration-label-input"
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
          placeholder="0:00"
        />
      }
      maxInput={
        <input
          type="text"
          className="duration-label-input"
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
      min={0}
      max={MAX_DURATION}
      value={[sliderMin, sliderMax]}
      onChange={([min, max]) =>
        handleSliderChange(snapToStep(min), snapToStep(max))
      }
    />
  );

  if (!option) return null;

  return (
    <SidebarListFilter
      title={props.title ?? <FormattedMessage id="duration" />}
      selected={selected}
      candidates={candidates}
      singleValue
      sectionID={props.sectionID ?? "duration"}
      onSelect={(item) => onSelectPreset(item)}
      onUnselect={onUnselect}
      preCandidates={selectedPreset === null ? customSlider : undefined}
      preSelected={selectedPreset === null ? undefined : customSlider}
    />
  );
}
