/**
 * The filter sidebar every scene list on the plugin draws.
 *
 * A port of Stash's `FilteredSidebarHeader` plus the four quick sections a
 * catalog list can answer (performers, studios, tags, duration). Stash's own
 * scene sidebar also carries rating, folder, markers, organized, duplicate
 * and performer age; those read the local library's files and history, which
 * this store does not hold, so they are absent rather than pretending.
 *
 * The sections are driven by the same `ListFilterModel` the dialog edits:
 * choosing a performer here and opening the dialog shows the same criterion.
 */
import { CriterionModifier, type ILabeledId } from "@/native/filter/types";
import type { CriterionOption } from "@/native/filter/criterion";
import { ObjectsCriterion, DurationCriterion } from "@/native/filter/criterion";
import type { ListFilterModel } from "@/native/filter/filter";
import {
  SidebarListFilter,
  type Option,
} from "@/native/filter/SidebarListFilter";
import { SearchTermInput } from "@/native/filter/SearchTermInput";
import type { FilterEntityKind } from "@/data/filter-entities";
import { withoutSelection } from "./selection";
import { loadFilterEntities } from "@/data/filter-entities";
import { Button, React, useDebounce, useIntl } from "@/native/stash";

/**
 * A picker's results, as the criterion editor and the sidebar want them.
 *
 * `skip` defers the request until the section is opened — Stash does the same,
 * because a closed section should not cost four source-shaped queries.
 */
export function makeEntityResults(
  kind: FilterEntityKind,
  endpoint: string,
  scope?: Record<string, unknown>
) {
  return function useResults(
    query: string,
    skip = false
  ): { results: ILabeledId[]; loading: boolean } {
    const [results, setResults] = React.useState<ILabeledId[]>([]);
    const [loading, setLoading] = React.useState(!skip);
    // The scope is a plain object rebuilt on every render; depending on it
    // by identity would refetch on each repaint and flash the previous list.
    const scopeKey = JSON.stringify(scope ?? {});
    // Only a different section or source starts from an empty list. A new
    // scope keeps what it had on screen until the answer lands: clearing it
    // for every request made the whole sidebar blink on each selection.
    const identity = kind + "|" + endpoint;
    const identityRef = React.useRef(identity);

    React.useEffect(() => {
      if (skip) {
        setResults([]);
        setLoading(false);
        return;
      }
      let alive = true;
      setLoading(true);
      if (identityRef.current !== identity) {
        identityRef.current = identity;
        setResults([]);
      }
      loadFilterEntities({ endpoint, kind, q: query, scope })
        .then((rows) => {
          if (!alive) return;
          setResults(
            rows.map((row) => ({
              id: row.id,
              label: row.name,
              inLibrary: row.in_library,
            }))
          );
          setLoading(false);
        })
        .catch(() => {
          if (!alive) return;
          // A picker that cannot answer shows no candidates; the list itself
          // still works, and the dialog's other criteria are unaffected.
          setResults([]);
          setLoading(false);
        });
      return () => {
        alive = false;
      };
    }, [kind, endpoint, query, skip, scopeKey]);

    return { results, loading };
  };
}

/**
 * The dialog's `entityResults` prop: one results hook per kind.
 *
 * Each kind's hook is the same function — the criterion editor calls it during
 * its own render, which is what makes it a hook at all — so the factory is
 * only a lookup.
 */
export function entityResults(
  endpoint: string,
  scope?: Record<string, unknown>
) {
  return (kind: FilterEntityKind) => makeEntityResults(kind, endpoint, scope);
}

function defaultModifier(singleValue: boolean): CriterionModifier {
  return singleValue
    ? CriterionModifier.Includes
    : CriterionModifier.IncludesAll;
}

/** The "(any)" / "(none)" / "(any of)" / "(only)" candidates. */
function modifierCandidates(props: {
  modifier: CriterionModifier;
  fallback: CriterionModifier;
  hasSelected: boolean;
  hasExcluded: boolean;
  singleValue: boolean;
  intl: { formatMessage(descriptor: { id: string }): string };
}): Option[] {
  const values: string[] = [];
  if (
    props.modifier === props.fallback &&
    !props.hasSelected &&
    !props.hasExcluded
  ) {
    values.push("any", "none");
  }
  if (
    !props.singleValue &&
    props.modifier === props.fallback &&
    props.hasSelected
  ) {
    values.push("any_of");
  }
  if (
    !props.singleValue &&
    props.modifier === props.fallback &&
    props.hasSelected &&
    !props.hasExcluded
  ) {
    values.push("only");
  }
  return values.map((value) => ({
    id: value,
    label: `(${props.intl.formatMessage({ id: `criterion_modifier_values.${value}` })})`,
    className: "modifier-object",
    canExclude: false,
  }));
}

function toOptions(entities: ILabeledId[]): Option[] {
  return entities.map((entity) => ({
    id: entity.id,
    label: entity.label,
    inLibrary: entity.inLibrary,
  }));
}

function EntitySection(props: {
  kind: FilterEntityKind;
  option: CriterionOption;
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
  endpoint: string;
  title: string;
  singleValue: boolean;
  scope?: Record<string, unknown>;
}): unknown {
  const intl = useIntl();
  const [opened, setOpened] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [displayQuery, setDisplayQuery] = React.useState("");
  const debouncedSetQuery = useDebounce(setQuery, 250);

  // The picker asks the same question the list does, minus the criterion this
  // section owns: a section never narrows itself, or its candidates would
  // shrink to what is already selected.
  // Native keeps this section's own criterion in the query unless its modifier
  // is "includes" (any of): with the default "includes all", the candidates are
  // the entities that appear *with* the selected ones — a performer list
  // narrows to co-stars, which is the behaviour a reader sees and expects.
  // See PerformersFilter/StudiosFilter/TagsFilter in Stash's List/filters.
  const ownCriterion = props.filter.criteriaFor(props.option.type)[0] as
    | ObjectsCriterion
    | undefined;
  const dropOwn =
    ownCriterion === undefined ||
    ownCriterion.modifier === CriterionModifier.Includes;
  const scope = React.useMemo(() => {
    const base = dropOwn
      ? props.filter.replaceCriteria(props.option.type, [])
      : props.filter;
    const criteria = base.criteria.length ? base.makeFilter() : undefined;
    return criteria ? { ...(props.scope ?? {}), criteria } : props.scope;
  }, [props.filter, props.option.type, props.scope, dropOwn]);
  // A feed always has one source once it has answered; asking before that
  // would list every source's entities and then swap them for one source's.
  const waitingForSource = props.scope?.stream !== undefined && !props.endpoint;
  const useResults = makeEntityResults(props.kind, props.endpoint, scope);
  const { results } = useResults(query, !opened || waitingForSource);

  const criterion = props.filter.criteriaFor(props.option.type)[0] as
    | ObjectsCriterion
    | undefined;
  const fallback = defaultModifier(props.singleValue);
  const items = criterion?.value.items ?? [];
  const excluded = criterion?.value.excluded ?? [];
  // Stash draws the modifier itself as a selected chip: "(none)" for an
  // IS_NULL criterion, "(any)" for NOT_NULL, "(any of)" / "(only)" for the
  // two multi modifiers. Without this a criterion set in the dialog — or in
  // the address, or by another section — read as "nothing chosen here".
  const modifier = criterion?.modifier ?? fallback;
  const modifierEntries: Array<[string, boolean]> = [
    ["any", modifier === CriterionModifier.NotNull],
    ["none", modifier === CriterionModifier.IsNull],
    ["any_of", !props.singleValue && modifier === CriterionModifier.Includes],
    ["only", !props.singleValue && modifier === CriterionModifier.Equals],
  ];
  const selected: Option[] = [
    ...modifierEntries
      .filter(([, on]) => on)
      .map(([key]) => ({
        id: key,
        label: `(${intl.formatMessage({ id: `criterion_modifier_values.${key}` })})`,
        className: "modifier-object",
      })),
    ...toOptions(items),
  ];
  // A null criterion asks a yes/no question about the link, so the picker
  // has nothing to list (native hides the candidates the same way).
  const asksAboutPresence =
    modifier === CriterionModifier.IsNull ||
    modifier === CriterionModifier.NotNull;

  const candidates = asksAboutPresence
    ? []
    : toOptions(results).filter(
        (candidate) =>
          !items.some((item) => item.id === candidate.id) &&
          !excluded.some((item) => item.id === candidate.id)
      );

  function replace(next: ObjectsCriterion): void {
    props.setFilter(props.filter.replaceCriteria(props.option.type, [next]));
  }

  function onSelect(item: Option, exclude: boolean): void {
    const next = (criterion?.clone() ??
      props.option.makeCriterion()) as ObjectsCriterion;
    if (item.className === "modifier-object") {
      next.modifier =
        item.id === "any"
          ? CriterionModifier.NotNull
          : item.id === "none"
            ? CriterionModifier.IsNull
            : item.id === "only"
              ? CriterionModifier.Equals
              : CriterionModifier.Includes;
      replace(next);
      return;
    }
    const value = { id: item.id, label: item.label };
    if (exclude) next.value.excluded = [...(next.value.excluded ?? []), value];
    else next.value.items = [...next.value.items, value];
    replace(next);
  }

  function onUnselect(item: Option, exclude: boolean): void {
    if (!criterion) return;
    if (item.className === "modifier-object") {
      const next = criterion.clone() as ObjectsCriterion;
      next.modifier = fallback;
      replace(next);
      return;
    }
    // Removing one entry is not removing the criterion: the list keeps the
    // rest, and the criterion only goes away when nothing is left in it.
    // (Native's useSelectionState does the same, via `isValid`.)
    const next = withoutSelection(criterion, item.id, exclude);
    if (next.isValid()) replace(next);
    else props.setFilter(props.filter.removeCriterion(props.option.type));
  }

  return (
    <SidebarListFilter
      title={props.title}
      selected={selected}
      excluded={toOptions(excluded)}
      candidates={candidates}
      modifierCandidates={modifierCandidates({
        modifier,
        fallback,
        hasSelected: items.length > 0,
        hasExcluded: excluded.length > 0,
        singleValue: props.singleValue,
        intl,
      })}
      // The sidebar does not take `singleValue`: Stash passes it only to the
      // *modifier* semantics (a studio list starts at "includes", never
      // "includes all"), while the rows themselves keep their icons — the
      // plus on a candidate and the minus beside it. Hiding them here was
      // why studio rows lost both.
      canExclude={modifier !== CriterionModifier.Equals}
      query={displayQuery}
      setQuery={(value: string) => {
        setDisplayQuery(value);
        debouncedSetQuery(value);
      }}
      onSelect={onSelect}
      onUnselect={onUnselect}
      onOpen={() => setOpened(true)}
      sectionID={props.kind}
    />
  );
}

/** Duration presets, the same bands Stash's sidebar offers. */
const DURATION_PRESETS = [
  { id: "0-5", label: "0-5 min", min: 0, max: 300 },
  { id: "5-10", label: "5-10 min", min: 300, max: 600 },
  { id: "10-20", label: "10-20 min", min: 600, max: 1200 },
  { id: "20-40", label: "20-40 min", min: 1200, max: 2400 },
  { id: "40+", label: "40+ min", min: 2400, max: null },
];

function DurationSection(props: {
  option: CriterionOption;
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
  title: string;
}): unknown {
  const criterion = props.filter.criteriaFor("duration")[0] as
    | DurationCriterion
    | undefined;

  const selectedPreset = DURATION_PRESETS.find((preset) => {
    if (!criterion) return false;
    if (preset.max === null) {
      return (
        criterion.modifier === CriterionModifier.GreaterThan &&
        criterion.value.value === preset.min
      );
    }
    return (
      criterion.modifier === CriterionModifier.Between &&
      criterion.value.value === preset.min &&
      criterion.value.value2 === preset.max
    );
  });

  const selected: Option[] = selectedPreset
    ? [{ id: selectedPreset.id, label: selectedPreset.label }]
    : [];

  function onSelect(item: Option): void {
    const preset = DURATION_PRESETS.find(
      (candidate) => candidate.id === item.id
    );
    if (!preset) return;
    const next = (criterion?.clone() ??
      props.option.makeCriterion()) as DurationCriterion;
    if (preset.max === null) {
      next.modifier = CriterionModifier.GreaterThan;
      next.value.value = preset.min;
      next.value.value2 = undefined;
    } else {
      next.modifier = CriterionModifier.Between;
      next.value.value = preset.min;
      next.value.value2 = preset.max;
    }
    props.setFilter(props.filter.replaceCriteria("duration", [next]));
  }

  return (
    <SidebarListFilter
      title={props.title}
      selected={selected}
      candidates={DURATION_PRESETS.map((preset) => ({
        id: preset.id,
        label: preset.label,
        className: "duration-preset",
      }))}
      singleValue
      sectionID="duration"
      onSelect={(item) => onSelect(item)}
      onUnselect={() =>
        props.setFilter(props.filter.removeCriterion("duration"))
      }
    />
  );
}

export function SceneFilterHeader(props: {
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
  onEditFilter: () => void;
}): unknown {
  const intl = useIntl();

  return (
    <>
      <div className="sidebar-search-container">
        <SearchTermInput
          filter={props.filter}
          onFilterUpdate={props.setFilter}
        />
      </div>
      <div>
        <Button
          className="edit-filter-button"
          size="sm"
          onClick={() => props.onEditFilter()}
        >
          {intl.formatMessage({ id: "search_filter.edit_filter" })}
        </Button>
      </div>
    </>
  );
}

export function SceneFilterSections(props: {
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
  endpoint: string;
  scope?: Record<string, unknown>;
  options: {
    performers: CriterionOption;
    studios: CriterionOption;
    tags: CriterionOption;
    duration: CriterionOption;
  };
}): unknown {
  const intl = useIntl();
  return (
    <>
      <EntitySection
        kind="studios"
        option={props.options.studios}
        filter={props.filter}
        setFilter={props.setFilter}
        endpoint={props.endpoint}
        scope={props.scope}
        title={intl.formatMessage({ id: "studios" })}
        singleValue
      />
      <EntitySection
        kind="performers"
        option={props.options.performers}
        filter={props.filter}
        setFilter={props.setFilter}
        endpoint={props.endpoint}
        scope={props.scope}
        title={intl.formatMessage({ id: "performers" })}
        singleValue={false}
      />
      <EntitySection
        kind="tags"
        option={props.options.tags}
        filter={props.filter}
        setFilter={props.setFilter}
        endpoint={props.endpoint}
        scope={props.scope}
        title={intl.formatMessage({ id: "tags" })}
        singleValue={false}
      />
      <DurationSection
        option={props.options.duration}
        filter={props.filter}
        setFilter={props.setFilter}
        title={intl.formatMessage({ id: "duration" })}
      />
    </>
  );
}

export function SceneFilterFooter(props: {
  total: number;
  onClose: () => void;
}): unknown {
  const intl = useIntl();
  return (
    <div className="sidebar-footer">
      <Button className="sidebar-close-button" onClick={props.onClose}>
        {intl.formatMessage(
          { id: "actions.show_count_results" },
          { count: props.total }
        )}
      </Button>
    </div>
  );
}

/** The sidebar's option objects, from the model's own list. */
export function sceneFilterOptions(filter: ListFilterModel): {
  performers: CriterionOption;
  studios: CriterionOption;
  tags: CriterionOption;
  duration: CriterionOption;
} {
  const find = (type: string): CriterionOption => {
    const option = filter.options.criterionOptions.find(
      (candidate) => candidate.type === type
    );
    if (!option) throw new Error(`no criterion option for ${type}`);
    return option;
  };
  return {
    performers: find("performers"),
    studios: find("studios"),
    tags: find("tags"),
    duration: find("duration"),
  };
}
