// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * Copied from Stash, ui/v2.5/src/components/List/ModifierSelect.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash; props are typed plainly; `classnames`
 * is replaced by the one class the button needs; the modifier type is the
 * local one from ./types.
 */
import { Button, FormControl, FormGroup, React, useIntl } from "../stash";
import { ModifierCriterion } from "./criterion";
import type { CriterionModifier } from "./types";
import { CriterionModifier as Modifier } from "./types";

const defaultOptions: CriterionModifier[] = [
  Modifier.IsNull,
  Modifier.NotNull,
  Modifier.Equals,
  Modifier.NotEquals,
  Modifier.Includes,
  Modifier.Excludes,
  Modifier.GreaterThan,
  Modifier.LessThan,
  Modifier.Between,
  Modifier.NotBetween,
];

interface IModifierSelect {
  options?: CriterionModifier[];
  value: CriterionModifier;
  onChanged: (m: CriterionModifier) => void;
}

export function ModifierSelectorButtons(props: IModifierSelect): unknown {
  const intl = useIntl();
  const options = props.options ?? defaultOptions;

  return (
    <FormGroup className="modifier-options">
      {options.map((m) => (
        <Button
          className={`modifier-option${props.value === m ? " selected" : ""}`}
          key={m}
          onClick={() => props.onChanged(m)}
        >
          {ModifierCriterion.getModifierLabel(intl, m)}
        </Button>
      ))}
    </FormGroup>
  );
}

export function ModifierSelect(props: IModifierSelect): unknown {
  const intl = useIntl();
  const options = props.options ?? defaultOptions;

  return (
    <FormControl
      as="select"
      onChange={(e: { target: { value: string } }) =>
        props.onChanged(e.target.value as CriterionModifier)
      }
      value={props.value}
      className="btn-secondary modifier-selector"
    >
      {options.map((m) => (
        <option key={m} value={m}>
          {ModifierCriterion.getModifierLabel(intl, m)}
        </option>
      ))}
    </FormControl>
  );
}
