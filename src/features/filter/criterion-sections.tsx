// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The sections for specific criteria.
 *
 * Each one names its criterion type, the glyph its values draw and, where it
 * has one, its title; the generic row mechanism stays in `sections`. Released,
 * scene state, library and status are the plugin's own criteria, so there is
 * no native component to port; the pickers that do have one live under
 * `native/filter`.
 */
import { SidebarSection } from "@/native/Sidebar";
import type { ListFilterModel } from "@/native/filter/filter";
import {
  faBox,
  faCalendarCheck,
  faCalendarXmark,
  faCloud,
  faSatelliteDish,
  Icon,
  React,
} from "@/native/stash";
import { t } from "@/lib/i18n";
import { STATE_LOOK } from "@/ui/state-filter-button";
import { MultiOptionSection } from "./sections";
import { CandidateRows, ChosenRows } from "./state/chooser";
import { StatusCriterion, type StateSelection } from "./state/model";

const EMPTY_SELECTION: StateSelection = {
  modifier: "",
  included: [],
  excluded: [],
};

/** The release window: released, upcoming, or both. */
export function ReleasedSection(props: {
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
}): unknown {
  return (
    <MultiOptionSection
      type="released"
      leading={(value) =>
        value === "released" ? faCalendarCheck : faCalendarXmark
      }
      {...props}
    />
  );
}

/** The scene state: normal, wanted, ignored. */
export function SceneStateSection(props: {
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
}): unknown {
  return (
    <MultiOptionSection
      type="scene_state"
      leading={(value) => STATE_LOOK[value as keyof typeof STATE_LOOK]?.icon}
      {...props}
    />
  );
}

/** The library half: owned, missing, or both when neither is picked. */
export function LibrarySection(props: {
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
}): unknown {
  return (
    <MultiOptionSection
      type="library"
      leading={(value) => (value === "owned" ? faBox : faCloud)}
      {...props}
    />
  );
}

/** The state field's section: the injected filter's rows, in the sidebar. */
export function StatusSection(props: {
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
}): unknown {
  const criterion = props.filter.criteriaFor("status")[0] as
    | StatusCriterion
    | undefined;
  const selection = criterion?.selection ?? EMPTY_SELECTION;

  function onChange(next: StateSelection): void {
    const current = props.filter.criteriaFor("status")[0] as
      | StatusCriterion
      | undefined;
    if (
      !next.modifier &&
      next.included.length === 0 &&
      next.excluded.length === 0
    ) {
      props.setFilter(props.filter.removeCriterion("status"));
      return;
    }
    const target = current
      ? (current.clone() as StatusCriterion)
      : (props.filter.makeCriterion("status") as StatusCriterion);
    target.selection = next;
    props.setFilter(props.filter.replaceCriteria("status", [target]));
  }

  return (
    <SidebarSection
      className="sidebar-list-filter"
      sectionID="status"
      text={
        <>
          <span>{t("sdl.filter.state")}</span>
          <Icon className="sdl-sidebar-mark" icon={faSatelliteDish} />
        </>
      }
      outsideCollapse={<ChosenRows selection={selection} onChange={onChange} />}
    >
      <div className="queryable-candidate-list">
        <CandidateRows selection={selection} onChange={onChange} />
      </div>
    </SidebarSection>
  );
}
