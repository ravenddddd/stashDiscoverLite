/**
 * The performers view's filter kit.
 *
 * The dialog, chips, sidebar shell and criterion editors are the scenes
 * page's (`@/native/filter` and `../kit`); this module composes the
 * performer sidebar's sections. The gender criterion is Stash's own option
 * list, so the section is the native `SidebarListFilter`: pick values to
 * include, with (any)/(none) for the null modifiers.
 */
import {
  type Criterion,
  type CriterionOption,
  type ModifierCriterionOption,
  MultiStringCriterion,
} from "@/native/filter/criterion";
import { SidebarBooleanFilter } from "@/native/filter/BooleanFilter";
import { SidebarAgeFilter } from "@/native/filter/SidebarAgeFilter";
import { SidebarOptionFilter } from "@/native/filter/OptionFilter";
import { ModifierSelectorButtons } from "@/native/filter/ModifierSelect";
import type { ListFilterModel } from "@/native/filter/filter";
import { CriterionModifier } from "@/native/filter/types";
// biome-ignore lint/correctness/noUnusedImports: JSX needs React in scope.
import { FormCheck, React } from "@/native/stash";
import { type FilterKit, useFilterKit } from "../kit";
import {
  GENDER_VALUES,
  genderValueLabel,
  PerformerListFilterOptions,
  StatusCriterion,
} from "./model";
import { DialogRows } from "../state/chooser";
import {
  ReleasedSection,
  SceneStateSection,
  StatusSection,
} from "../criterion-sections";

function optionOf(type: string): CriterionOption {
  const option = PerformerListFilterOptions.criterionOptions.find(
    (candidate) => candidate.type === type
  );
  if (!option) throw new Error(`performers filter has no ${type} criterion`);
  return option;
}

/** No criterion here carries an entity picker; the dialog never asks. */
const noEntityResults = () => () => ({
  results: [],
  loading: false,
});

/** The criteria this plugin adds to Stash's own, marked in the dialog. */
const PLUGIN_CRITERIA = new Set(["status", "released", "scene_state"]);

export type PerformerFilterKit = FilterKit;

/** The gender editor, with the host's words instead of the raw enum text. */
function GenderOptionList(props: {
  criterion: MultiStringCriterion;
  setCriterion: (next: Criterion) => void;
}): unknown {
  function toggle(value: string): void {
    const next = props.criterion.clone() as MultiStringCriterion;
    next.value = next.value.includes(value)
      ? next.value.filter((entry) => entry !== value)
      : [...next.value, value];
    props.setCriterion(next);
  }

  const modifierOptions =
    props.criterion.modifierCriterionOption().modifierOptions;
  const isNull =
    props.criterion.modifier === CriterionModifier.IsNull ||
    props.criterion.modifier === CriterionModifier.NotNull;

  return (
    <div>
      {modifierOptions && modifierOptions.length > 1 ? (
        <ModifierSelectorButtons
          options={modifierOptions}
          value={props.criterion.modifier}
          onChanged={(modifier) => {
            const next = props.criterion.clone() as MultiStringCriterion;
            next.modifier = modifier;
            props.setCriterion(next);
          }}
        />
      ) : null}
      {isNull ? null : (
        <div className="option-list-filter">
          {GENDER_VALUES.map((value) => (
            <FormCheck
              id={`${props.criterion.getId()}-${value}`}
              key={value}
              type="checkbox"
              checked={props.criterion.value.includes(value)}
              label={genderValueLabel(value)}
              onChange={() => toggle(value)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function usePerformerFilter(props: {
  filter: ListFilterModel;
  total: number;
  onApply(next: ListFilterModel): void;
  /** The list's rows are all library records; the library switch is moot. */
  libraryLocked?: boolean;
}): PerformerFilterKit {
  /** The state card's rows, the same ones the injected filter draws. */
  function renderCriterion(
    criterion: Criterion,
    setCriterion: (next: Criterion) => void
  ): unknown {
    if (
      criterion instanceof MultiStringCriterion &&
      criterion.criterionOption.type === "gender"
    ) {
      return (
        <GenderOptionList criterion={criterion} setCriterion={setCriterion} />
      );
    }
    if (!(criterion instanceof StatusCriterion)) return undefined;
    return (
      <DialogRows
        selection={criterion.selection}
        onChange={(selection) => {
          const next = criterion.clone() as StatusCriterion;
          next.selection = selection;
          setCriterion(next);
        }}
      />
    );
  }

  return useFilterKit({
    filter: props.filter,
    total: props.total,
    apply: props.onApply,
    entityResults: noEntityResults,
    renderCriterion: renderCriterion,
    hiddenTypes: props.libraryLocked ? ["library"] : undefined,
    pluginCriteria: PLUGIN_CRITERIA,
    sections: (filter, setFilter) => (
      <>
        <ReleasedSection filter={filter} setFilter={setFilter} />
        <StatusSection filter={filter} setFilter={setFilter} />
        <SceneStateSection filter={filter} setFilter={setFilter} />
        <SidebarBooleanFilter
          option={optionOf("filter_favorites")}
          filter={filter}
          setFilter={setFilter}
          sectionID="favourite"
        />
        <SidebarOptionFilter
          option={optionOf("gender") as ModifierCriterionOption}
          labelOf={genderValueLabel}
          filter={filter}
          setFilter={setFilter}
          sectionID="gender"
        />
        <SidebarAgeFilter
          option={optionOf("age")}
          filter={filter}
          setFilter={setFilter}
        />
      </>
    ),
  });
}
