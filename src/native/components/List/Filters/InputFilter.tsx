/**
 * Copied from Stash, ui/v2.5/src/components/List/Filters/InputFilter.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash and ./criterion; props are typed
 * plainly.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
import { FormControl, FormGroup, React } from "../../../stash";
import type {
  CriterionValue,
  ModifierCriterion,
} from "../../../models/list-filter/criteria/criterion";

export function InputFilter(props: {
  criterion: ModifierCriterion<CriterionValue>;
  onValueChanged: (value: string) => void;
}): unknown {
  return (
    <FormGroup>
      <FormControl
        className="btn-secondary"
        type={props.criterion.modifierCriterionOption().inputType}
        onChange={(event: { target: { value: string } }) =>
          props.onValueChanged(event.target.value)
        }
        value={props.criterion.value ? props.criterion.value.toString() : ""}
      />
    </FormGroup>
  );
}
