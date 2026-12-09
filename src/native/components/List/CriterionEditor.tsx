/**
 * Copied from Stash, ui/v2.5/src/components/List/CriterionEditor.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash and ./; props are typed plainly; the
 * branches for the criterion classes this plugin does not carry are gone.
 * The entity picker's data source comes in as `entityResults`, because the
 * ids a scene row holds are box ids from the plugin's own store — a native
 * GraphQL query would answer with local-library ids that match nothing.
 * `OptionCriterion` is handled at the top level (its options carry a single
 * modifier, so the generic modifier buttons would be empty), and
 * `lodash.cloneDeep` is the criterion's `clone()`.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
import { React } from "../../stash";
import type {
  Criterion,
  CriterionValue,
  ModifierCriterion,
} from "../../models/list-filter/criteria/criterion";
import {
  DateCriterion,
  DurationCriterion,
  MultiStringCriterion,
  NumberCriterion,
  ObjectsCriterion,
  OptionCriterion,
} from "../../models/list-filter/criteria/criterion";
import { BooleanFilter } from "./Filters/BooleanFilter";
import { BooleanCriterion } from "../../models/list-filter/criteria/criterion";
import { DateFilter } from "./Filters/DateFilter";
import { DurationFilter } from "./Filters/DurationFilter";
import { InputFilter } from "./Filters/InputFilter";
import { ModifierSelectorButtons } from "./ModifierSelect";
import { NumberFilter } from "./Filters/NumberFilter";
import { OptionFilter, OptionListFilter } from "./Filters/OptionFilter";
import { ObjectsFilter } from "./Filters/SelectableFilter";
import { CountrySelect } from "../Shared/CountrySelect";
import type { ILabeledId } from "../../models/list-filter/types";
import { CriterionModifier } from "../../models/list-filter/types";

export type EntityKind = "performers" | "studios" | "tags";

export type IEntityResults = (kind: EntityKind) => (query: string) => {
  results: ILabeledId[];
  loading: boolean;
};

function GenericCriterionEditor(props: {
  criterion: ModifierCriterion<CriterionValue>;
  setCriterion: (c: Criterion) => void;
  entityResults: IEntityResults;
}): unknown {
  const { criterion, setCriterion } = props;
  const { modifierOptions } = criterion.modifierCriterionOption();

  // An entity list draws its own include/exclude controls, so the modifier
  // buttons above it would be a second way to say the same thing.
  const showModifierSelector =
    !(criterion instanceof ObjectsCriterion) &&
    modifierOptions &&
    modifierOptions.length > 1;

  const alwaysShowFilter = criterion instanceof ObjectsCriterion;

  function onChangedModifier(modifier: CriterionModifier): void {
    const next = criterion.clone();
    next.modifier = modifier;
    setCriterion(next);
  }

  function onValueChanged(value: unknown): void {
    const next = criterion.clone();
    (next as { value: unknown }).value = value;
    setCriterion(next);
  }

  let valueControl: unknown = null;

  if (
    !alwaysShowFilter &&
    (criterion.modifier === CriterionModifier.IsNull ||
      criterion.modifier === CriterionModifier.NotNull)
  ) {
    valueControl = null;
  } else if (criterion instanceof ObjectsCriterion) {
    const kind = criterion.modifierCriterionOption().inputType as EntityKind;
    valueControl = (
      <ObjectsFilter
        criterion={criterion}
        setCriterion={(next) => setCriterion(next)}
        useResults={props.entityResults(kind)}
        singleValue={kind === "studios"}
      />
    );
  } else if (criterion instanceof DurationCriterion) {
    valueControl = (
      <DurationFilter
        criterion={criterion}
        onValueChanged={(value) => onValueChanged(value)}
      />
    );
  } else if (criterion instanceof NumberCriterion) {
    valueControl = (
      <NumberFilter
        criterion={criterion}
        onValueChanged={(value) => onValueChanged(value)}
      />
    );
  } else if (criterion instanceof DateCriterion) {
    valueControl = (
      <DateFilter
        criterion={criterion}
        onValueChanged={(value) => onValueChanged(value)}
      />
    );
  } else if (criterion instanceof MultiStringCriterion) {
    valueControl = (
      <OptionListFilter
        criterion={criterion as ModifierCriterion<string[]>}
        setCriterion={(next) => setCriterion(next)}
      />
    );
  } else if (
    criterion.criterionOption.type === "country" &&
    (criterion.modifier === CriterionModifier.Equals ||
      criterion.modifier === CriterionModifier.NotEquals)
  ) {
    valueControl = (
      <CountrySelect
        value={String(criterion.value ?? "")}
        onChange={(value: string) => onValueChanged(value ?? "")}
        menuPortalTarget={document.body}
      />
    );
  } else {
    valueControl = (
      <InputFilter
        criterion={criterion}
        onValueChanged={(value) => onValueChanged(value)}
      />
    );
  }

  return (
    <div>
      {showModifierSelector ? (
        <ModifierSelectorButtons
          options={modifierOptions}
          value={criterion.modifier}
          onChanged={onChangedModifier}
        />
      ) : null}
      {valueControl}
    </div>
  );
}

export function CriterionEditor(props: {
  criterion: Criterion;
  setCriterion: (c: Criterion) => void;
  entityResults: IEntityResults;
}): unknown {
  if (props.criterion instanceof OptionCriterion) {
    return (
      <div className="criterion-editor">
        <OptionFilter
          criterion={props.criterion}
          setCriterion={(c) => props.setCriterion(c)}
        />
      </div>
    );
  }

  if (props.criterion instanceof BooleanCriterion) {
    return (
      <div className="criterion-editor">
        <BooleanFilter
          criterion={props.criterion}
          setCriterion={(next) => props.setCriterion(next)}
        />
      </div>
    );
  }

  return (
    <div className="criterion-editor">
      <GenericCriterionEditor
        criterion={props.criterion as ModifierCriterion<CriterionValue>}
        setCriterion={props.setCriterion}
        entityResults={props.entityResults}
      />
    </div>
  );
}
