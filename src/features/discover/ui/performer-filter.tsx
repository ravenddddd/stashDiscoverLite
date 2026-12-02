/**
 * The performers view's filter kit.
 *
 * The dialog, chips, sidebar shell and criterion editors are the scenes
 * page's (`@/native/filter` and `@/ui/scene-filter`); this module adds the
 * performer sidebar section. The gender criterion is Stash's own option
 * list, so the section is the native `SidebarListFilter`: pick values to
 * include, with (any)/(none) for the null modifiers.
 */
import { criterionName } from "@/native/filter/criterion";
import type { Criterion } from "@/native/filter/criterion";
import { MultiStringCriterion } from "@/native/filter/criterion";
import { EditFilterDialog } from "@/native/filter/EditFilterDialog";
import { FilterButton } from "@/native/filter/FilterButton";
import { FilterTags } from "@/native/filter/FilterTags";
import { ModifierSelectorButtons } from "@/native/filter/ModifierSelect";
import type { ListFilterModel } from "@/native/filter/filter";
import {
  SidebarListFilter,
  type Option,
} from "@/native/filter/SidebarListFilter";
import { CriterionModifier } from "@/native/filter/types";
import { Sidebar } from "@/native/Sidebar";
import {
  faSatelliteDish,
  FormCheck,
  Icon,
  React,
  useIntl,
} from "@/native/stash";
import {
  SceneFilterFooter,
  SceneFilterHeader,
} from "@/ui/scene-filter/sidebar";
import {
  GENDER_VALUES,
  genderValueLabel,
  PerformerListFilterOptions,
  StatusCriterion,
} from "../data/performer-filter";
import { DialogRows } from "@/features/entity/state-chooser";
import {
  AgeSection,
  FavouriteSection,
  ReleasedSection,
  SceneStateSection,
  StatusSection,
} from "./performer-sidebar";

/** No criterion here carries an entity picker; the dialog never asks. */
const noEntityResults = () => () => ({
  results: [],
  loading: false,
});

/** The criteria this plugin adds to Stash's own, marked in the dialog. */
const PLUGIN_CRITERIA = new Set(["status", "released", "scene_state"]);

export interface PerformerFilterKit {
  button: unknown;
  tags: unknown;
  dialog: unknown;
  sidebar: unknown;
  sidebarOpen: boolean;
  setSidebarOpen(open: boolean): void;
  openDialog(criterionType?: string): void;
}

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
  const intl = useIntl();
  const [showSidebar, setShowSidebar] = React.useState(false);
  const [editing, setEditing] = React.useState<string | null | undefined>(
    undefined
  );

  const openDialog = React.useCallback((criterionType?: string) => {
    setEditing(criterionType ?? null);
  }, []);

  const genderOption = PerformerListFilterOptions.criterionOptions.find(
    (option) => option.type === "gender"
  );
  const genderCriterion = props.filter.criteria.find(
    (criterion) => criterion.criterionOption.type === "gender"
  ) as MultiStringCriterion | undefined;
  const values = new Set(genderCriterion?.value ?? []);
  // Stash's own gender list: the values are its display strings, not a
  // plugin catalog.
  const options: Option[] = GENDER_VALUES.map((value) => ({
    id: value,
    label: genderValueLabel(value),
  }));
  const anyOption: Option = {
    id: "any",
    className: "modifier-object",
    label: `(${intl.formatMessage({ id: "criterion_modifier_values.any" })})`,
  };
  const noneOption: Option = {
    id: "none",
    className: "modifier-object",
    label: `(${intl.formatMessage({ id: "criterion_modifier_values.none" })})`,
  };
  const isNull = genderCriterion?.modifier === CriterionModifier.IsNull;
  const isNotNull = genderCriterion?.modifier === CriterionModifier.NotNull;
  // The chosen modifier sits in the selected list (with its check); the
  // candidates offer the values, and the two null modifiers only while no
  // value is selected — Stash's own `getModifierCandidates` rule.
  const selected = isNull
    ? [noneOption]
    : isNotNull
      ? [anyOption]
      : options.filter((option) => values.has(option.id));
  const modifierCandidates =
    isNull || isNotNull || values.size > 0 ? [] : [anyOption, noneOption];
  const candidates = options.filter((option) => !values.has(option.id));

  function writeGender(modifier: CriterionModifier, list: string[]): void {
    const next = props.filter.clone();
    const criterion = (next.makeCriterion("gender") ??
      genderOption?.makeCriterion()) as MultiStringCriterion;
    if (!criterion) return;
    criterion.modifier = modifier;
    criterion.value = list;
    props.onApply(next.replaceCriteria("gender", [criterion]));
  }

  function onSelect(item: Option): void {
    if (item.id === "any" || item.id === "none") {
      writeGender(
        item.id === "any"
          ? CriterionModifier.NotNull
          : CriterionModifier.IsNull,
        []
      );
      return;
    }
    writeGender(CriterionModifier.Includes, [...values, item.id]);
  }

  function onUnselect(item: Option): void {
    if (item.id === "any" || item.id === "none") {
      props.onApply(props.filter.removeCriterion("gender"));
      return;
    }
    const next = [...values].filter((value) => value !== item.id);
    if (next.length === 0) {
      if (
        genderCriterion &&
        (genderCriterion.modifier === CriterionModifier.IsNull ||
          genderCriterion.modifier === CriterionModifier.NotNull)
      ) {
        writeGender(genderCriterion.modifier, []);
      } else {
        props.onApply(props.filter.removeCriterion("gender"));
      }
      return;
    }
    writeGender(CriterionModifier.Includes, next);
  }

  function onRemoveCriterion(criterion: Criterion): void {
    props.onApply(props.filter.removeCriterion(criterion.criterionOption.type));
  }

  function onRemoveAll(): void {
    props.onApply(props.filter.clearCriteria());
  }

  const sidebar = (
    <Sidebar hide={!showSidebar} onHide={() => setShowSidebar(false)}>
      <SceneFilterHeader
        filter={props.filter}
        setFilter={props.onApply}
        onEditFilter={() => openDialog()}
      />
      <ReleasedSection filter={props.filter} setFilter={props.onApply} />
      <StatusSection filter={props.filter} setFilter={props.onApply} />
      <SceneStateSection filter={props.filter} setFilter={props.onApply} />
      <FavouriteSection filter={props.filter} setFilter={props.onApply} />
      <SidebarListFilter
        title={genderOption ? criterionName(intl, genderOption) : ""}
        selected={selected}
        candidates={candidates}
        modifierCandidates={modifierCandidates}
        singleValue
        onSelect={(item) => onSelect(item)}
        onUnselect={(item) => onUnselect(item)}
        sectionID="gender"
      />
      <AgeSection filter={props.filter} setFilter={props.onApply} />
      <SceneFilterFooter
        total={props.total}
        onClose={() => setShowSidebar(false)}
      />
    </Sidebar>
  );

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

  const dialog =
    editing === undefined ? null : (
      <EditFilterDialog
        filter={props.filter}
        editingCriterion={editing ?? undefined}
        entityResults={noEntityResults}
        hiddenTypes={props.libraryLocked ? ["library"] : undefined}
        renderCriterion={renderCriterion}
        renderOptionMark={(option) =>
          PLUGIN_CRITERIA.has(option.type) ? (
            <Icon className="sdl-card-mark" icon={faSatelliteDish} />
          ) : undefined
        }
        onApply={(next) => {
          setEditing(undefined);
          props.onApply(next);
        }}
        onCancel={() => setEditing(undefined)}
      />
    );

  return {
    button: (
      <FilterButton
        count={props.filter.criteria.length}
        onClick={() => openDialog()}
      />
    ),
    tags:
      props.filter.criteria.length > 0 ? (
        <FilterTags
          criteria={props.filter.criteria}
          onEditCriterion={(criterion) =>
            openDialog(criterion.criterionOption.type)
          }
          onRemoveCriterion={onRemoveCriterion}
          onRemoveAll={onRemoveAll}
        />
      ) : null,
    dialog,
    sidebar,
    sidebarOpen: showSidebar,
    setSidebarOpen: setShowSidebar,
    openDialog,
  };
}
