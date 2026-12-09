/**
 * Copied from Stash, ui/v2.5/src/components/List/ModifierSelect.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash; props are typed plainly; `classnames`
 * is replaced by the one class the button needs; the modifier type is the
 * local one from ./types.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
import { Button, FormGroup, React, useIntl } from "../../stash";
import { ModifierCriterion } from "../../models/list-filter/criteria/criterion";
import type { CriterionModifier } from "../../models/list-filter/types";
import { CriterionModifier as Modifier } from "../../models/list-filter/types";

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
