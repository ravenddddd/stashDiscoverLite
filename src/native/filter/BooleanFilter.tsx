// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * `BooleanFilter` from Stash, components/List/Filters/BooleanFilter.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash; props are typed plainly. Clicking the
 * checked value clears it, as Stash's does, so the criterion can go back to
 * "unset".
 */
import { FormCheck, FormattedMessage, React } from "../stash";
import type { BooleanCriterion } from "./criterion";

export function BooleanFilter(props: {
  criterion: BooleanCriterion;
  setCriterion: (criterion: BooleanCriterion) => void;
}): unknown {
  function onSelect(value: boolean): void {
    const next = props.criterion.clone() as BooleanCriterion;
    const stored = value ? "true" : "false";
    next.value = next.value === stored ? "" : stored;
    props.setCriterion(next);
  }

  return (
    <div className="boolean-filter">
      <FormCheck
        id={`${props.criterion.getId()}-true`}
        onChange={() => onSelect(true)}
        checked={props.criterion.value === "true"}
        type="radio"
        label={<FormattedMessage id="true" />}
      />
      <FormCheck
        id={`${props.criterion.getId()}-false`}
        onChange={() => onSelect(false)}
        checked={props.criterion.value === "false"}
        type="radio"
        label={<FormattedMessage id="false" />}
      />
    </div>
  );
}
