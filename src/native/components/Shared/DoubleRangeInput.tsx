/**
 * Copied from Stash, ui/v2.5/src/components/Shared/DoubleRangeInput.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports React from ./stash; props are typed plainly (the
 * plugin's React shim has no `FC`).
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
import { React } from "../../stash";

export function DoubleRangeInput(props: {
  className?: string;
  minInput: unknown;
  maxInput: unknown;
  min?: number;
  max: number;
  value: [number, number];
  onChange(value: [number, number]): void;
}): unknown {
  const min = props.min ?? 0;
  const minValue = props.value[0];
  const maxValue = props.value[1];

  return (
    <div className={`double-range-input ${props.className ?? ""}`}>
      <div className="double-range-input-labels">
        {props.minInput}
        {props.maxInput}
      </div>
      <div className="double-range-sliders">
        <input
          type="range"
          min={min}
          max={props.max}
          step={1}
          value={minValue}
          onChange={(event: { target: { value: string } }) => {
            const rawValue = parseInt(event.target.value, 10);
            if (rawValue < maxValue) {
              props.onChange([rawValue, maxValue]);
            }
          }}
          className="double-range-slider double-range-slider-min"
        />
        <input
          type="range"
          min={min}
          max={props.max}
          step={1}
          value={maxValue}
          onChange={(event: { target: { value: string } }) => {
            const rawValue = parseInt(event.target.value, 10);
            if (rawValue > minValue) {
              props.onChange([minValue, rawValue]);
            }
          }}
          className="double-range-slider double-range-slider-max"
        />
      </div>
    </div>
  );
}
