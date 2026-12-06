// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The sidebar sections every scene-set list shares.
 *
 * Released, the scene state and the library half are list-own criteria: every
 * list that carries them draws one row per value, and picking one adds it to
 * the set. The option is looked up on the model, so the scenes list and the
 * performers list share the sections over their own option sets.
 */
import {
  criterionName,
  type ModifierCriterionOption,
  MultiStringCriterion,
} from "@/native/filter/criterion";
import type { ListFilterModel } from "@/native/filter/filter";
import {
  SidebarListFilter,
  type Option,
} from "@/native/filter/SidebarListFilter";
import {
  faBox,
  faCalendarCheck,
  faCalendarXmark,
  faCloud,
  faSatelliteDish,
  Icon,
  React,
  useIntl,
} from "@/native/stash";
import { t } from "@/lib/i18n";
import { STATE_LOOK } from "@/ui/state-filter-button";

/**
 * A scene-set criterion (released/upcoming, the scene state or the library
 * half) as a sidebar list: picking a value adds it to the set, unselecting
 * takes it out.
 */
export function MultiOptionSection(props: {
  type: "released" | "scene_state" | "library";
  sectionID: string;
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
}): unknown {
  const intl = useIntl();
  const option = props.filter.options.criterionOptions.find(
    (candidate) => candidate.type === props.type
  );
  if (!option) return null;
  const criterion = props.filter.criteriaFor(props.type)[0] as
    | MultiStringCriterion
    | undefined;
  const values = new Set(criterion?.value ?? []);
  const labels = option.optionLabels ?? {};
  const all = ((option as ModifierCriterionOption).options ?? []) as string[];
  const leadingOf = (value: string): unknown => {
    if (props.type === "released") {
      return value === "released" ? faCalendarCheck : faCalendarXmark;
    }
    if (props.type === "library") {
      return value === "owned" ? faBox : faCloud;
    }
    return STATE_LOOK[value as keyof typeof STATE_LOOK].icon;
  };
  const toOption = (value: string): Option => ({
    id: value,
    label: labels[value] ? t(labels[value]) : value,
    leading: leadingOf(value),
  });

  function write(next: string[]): void {
    if (!next.length) {
      props.setFilter(props.filter.removeCriterion(props.type));
      return;
    }
    const target = criterion
      ? (criterion.clone() as MultiStringCriterion)
      : (props.filter.makeCriterion(props.type) as MultiStringCriterion);
    target.value = next;
    props.setFilter(props.filter.replaceCriteria(props.type, [target]));
  }

  return (
    <SidebarListFilter
      title={
        <>
          <span>{criterionName(intl, option)}</span>
          <Icon className="sdl-sidebar-mark" icon={faSatelliteDish} />
        </>
      }
      selected={all.filter((value) => values.has(value)).map(toOption)}
      candidates={all.filter((value) => !values.has(value)).map(toOption)}
      singleValue
      onSelect={(item) => write([...values, item.id])}
      onUnselect={(item) =>
        write([...values].filter((value) => value !== item.id))
      }
      sectionID={props.sectionID}
    />
  );
}

/** The release window: released, upcoming, or both. */
export function ReleasedSection(props: {
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
}): unknown {
  return <MultiOptionSection type="released" sectionID="released" {...props} />;
}

/** The scene state: normal, wanted, ignored. */
export function SceneStateSection(props: {
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
}): unknown {
  return (
    <MultiOptionSection type="scene_state" sectionID="scene_state" {...props} />
  );
}
