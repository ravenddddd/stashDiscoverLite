// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The filter sidebar's generic section mechanisms.
 *
 * `MultiOptionSection` draws any valued criterion: one row per value, a glyph
 * the caller injects, the set written back. `EntitySection` draws a
 * query-backed entity picker for one kind, with the result hooks the dialog
 * shares. The sections for specific criteria — their type, glyph and title —
 * live in `criterion-sections`.
 */
import {
  criterionName,
  type CriterionOption,
  type ModifierCriterionOption,
  MultiStringCriterion,
  type ObjectsCriterion,
} from "@/native/models/list-filter/criteria/criterion";
import type { ListFilterModel } from "@/native/models/list-filter/filter";
import {
  useCandidates,
  useCriterion,
  useSelectionState,
} from "@/native/components/List/Filters/LabeledIdFilter";
import {
  SidebarListFilter,
  type Option,
} from "@/native/components/List/Filters/SidebarListFilter";
import {
  CriterionModifier,
  type CriterionType,
  type ILabeledId,
} from "@/native/models/list-filter/types";
import type { FilterEntityKind } from "@/data/filter-entities";
import { loadFilterEntities } from "@/data/filter-entities";
import {
  faSatelliteDish,
  Icon,
  React,
  useDebounce,
  useIntl,
} from "@/native/stash";
import { t } from "@/lib/i18n";

/**
 * A valued criterion as a sidebar list: picking a value adds it to the set,
 * unselecting takes it out. The criterion type is the caller's, so a section
 * only has to name its type, its rows' glyphs and (optionally) its title.
 */
export function MultiOptionSection(props: {
  /** The criterion this section edits. */
  type: CriterionType;
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
  /** The glyph one value draws; none when the section does not supply one. */
  leading?: (value: string) => unknown;
  /** Defaults to the criterion type, as native's sections do. */
  sectionID?: string;
  /** Overrides the criterion's own name. */
  title?: unknown;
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
  const modifierOption = option as ModifierCriterionOption;
  const all = (modifierOption.options ?? []) as string[];
  const toOption = (value: string): Option => ({
    id: value,
    label: labels[value] ? t(labels[value]) : value,
    leading: props.leading?.(value),
  });

  function write(next: string[]): void {
    if (!next.length) {
      props.setFilter(props.filter.removeCriterion(props.type));
      return;
    }
    const target = criterion
      ? (criterion.clone() as MultiStringCriterion)
      : (props.filter.makeCriterion(props.type) as MultiStringCriterion);
    // A section shows no modifier choice, so a write names the option's own:
    // a criterion decoded from an older address cannot keep one the section
    // never offered.
    target.modifier = modifierOption.defaultModifier;
    target.value = next;
    props.setFilter(props.filter.replaceCriteria(props.type, [target]));
  }

  return (
    <SidebarListFilter
      title={
        props.title ?? (
          <>
            <span>{criterionName(intl, option)}</span>
            <Icon className="sdl-sidebar-mark" icon={faSatelliteDish} />
          </>
        )
      }
      selected={all.filter((value) => values.has(value)).map(toOption)}
      candidates={all.filter((value) => !values.has(value)).map(toOption)}
      singleValue
      onSelect={(item) => write([...values, item.id])}
      onUnselect={(item) =>
        write([...values].filter((value) => value !== item.id))
      }
      sectionID={props.sectionID ?? props.type}
    />
  );
}

/**
 * A picker's results, as the criterion editor and the sidebar want them.
 *
 * `skip` defers the request until the section is opened — Stash does the same,
 * because a closed section should not cost four source-shaped queries.
 */
function makeEntityResults(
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
            // The library's own name wins, as it does on the cards and in
            // the detail modal: a tag the reader renamed in Stash is offered
            // under that name, and the server searches it too.
            rows.map((row) => ({
              id: row.id,
              label: row.local_name || row.name,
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

export function EntitySection(props: {
  kind: FilterEntityKind;
  option: CriterionOption;
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
  endpoint: string;
  title: string;
  singleValue: boolean;
  scope?: Record<string, unknown>;
}): unknown {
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
  const scopeKey = React.useMemo(() => JSON.stringify(scope ?? {}), [scope]);
  // The results hook is a factory; keying it on the scope's contents keeps a
  // repaint (a new filter model, a new scope object) from handing the list a
  // new identity for the same question.
  const useResults = React.useMemo(
    () => makeEntityResults(props.kind, props.endpoint, scope),
    // scopeKey stands in for scope: same contents, a new object.
    [props.kind, props.endpoint, scopeKey]
  );
  const { results } = useResults(query, !opened || waitingForSource);

  const { criterion, setCriterion } = useCriterion(
    props.option,
    props.filter,
    props.setFilter
  );
  const { selected, excluded, includingOnly, onSelect, onUnselect } =
    useSelectionState({
      criterion,
      setCriterion,
      singleValue: props.singleValue,
    });
  const { candidates, modifierCandidates } = useCandidates({
    criterion,
    queryResults: results,
    selected,
    excluded,
    singleValue: props.singleValue,
  });

  return (
    <SidebarListFilter
      title={props.title}
      selected={selected}
      excluded={excluded}
      candidates={candidates}
      modifierCandidates={modifierCandidates}
      // The sidebar does not take `singleValue`: Stash passes it only to the
      // *modifier* semantics (a studio list starts at "includes", never
      // "includes all"), while the rows themselves keep their icons — the
      // plus on a candidate and the minus beside it. Hiding them here was
      // why studio rows lost both.
      canExclude={!includingOnly}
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
