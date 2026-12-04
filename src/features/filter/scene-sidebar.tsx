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
import {
  criterionName,
  MultiStringCriterion,
  type CriterionOption,
  type ModifierCriterionOption,
} from "@/native/filter/criterion";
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
import {
  Button,
  faBox,
  faCalendarCheck,
  faCalendarXmark,
  faCloud,
  faHardDrive,
  faSatelliteDish,
  Icon,
  React,
  useDebounce,
  useIntl,
} from "@/native/stash";
import { DoubleRangeInput } from "@/native/DoubleRangeInput";
import { secondsToTimestamp } from "@/lib/format";
import { t } from "@/lib/i18n";
import { STATE_LOOK } from "@/ui/state-filter-button";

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

/** The slider's range: Stash draws 0-2 hours in five-minute steps. */
const MAX_DURATION = 7200;
const MAX_LABEL = "2+ hrs";
const DURATION_STEPS = [
  0, 120, 300, 600, 900, 1200, 1500, 1800, 2100, 2400, 2700, 3000, 3300, 3600,
  3900, 4200, 4500, 4800, 5100, 5400, 5700, 6000, 6300, 6600, 6900, 7200,
];

/** The nearest step the slider may land on. */
function snapToStep(value: number): number {
  if (value <= 0) return 0;
  if (value >= MAX_DURATION) return MAX_DURATION;
  let closest = DURATION_STEPS[0] ?? 0;
  let minDiff = Math.abs(value - closest);
  for (const step of DURATION_STEPS) {
    const diff = Math.abs(value - step);
    if (diff < minDiff) {
      minDiff = diff;
      closest = step;
    }
  }
  return closest;
}

/**
 * The duration band the way Stash draws it: presets, plus a two-thumb slider
 * over the whole range for a band of the reader's own. Values are seconds,
 * the unit the stored `duration` column uses; the inputs also take `10`
 * (minutes), `1:30` or `1:30:00`.
 */
function DurationSection(props: {
  option: CriterionOption;
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
  title: string;
}): unknown {
  const criterion = props.filter.criteriaFor("duration")[0] as
    | DurationCriterion
    | undefined;
  const currentMin = criterion?.value?.value ?? 0;
  const currentMax = criterion?.value?.value2 ?? MAX_DURATION;

  const [sliderMin, setSliderMin] = React.useState(currentMin);
  const [sliderMax, setSliderMax] = React.useState(currentMax);
  const [minInput, setMinInput] = React.useState(
    currentMin === 0 ? "0m" : secondsToTimestamp(currentMin)
  );
  const [maxInput, setMaxInput] = React.useState(
    currentMax >= MAX_DURATION ? MAX_LABEL : secondsToTimestamp(currentMax)
  );

  // The criterion can change without this control: the dialog, a chip's X,
  // or another surface. Resync whenever its values change, not only when it
  // disappears, or the next drag writes the stale range back.
  React.useEffect(() => {
    setSliderMin(currentMin);
    setSliderMax(currentMax);
    setMinInput(currentMin === 0 ? "0m" : secondsToTimestamp(currentMin));
    setMaxInput(
      currentMax >= MAX_DURATION ? MAX_LABEL : secondsToTimestamp(currentMax)
    );
  }, [currentMin, currentMax]);

  const selectedPreset = (() => {
    if (!criterion) return null;
    for (const preset of DURATION_PRESETS) {
      if (preset.max === null) {
        if (
          criterion.modifier === CriterionModifier.GreaterThan &&
          criterion.value.value === preset.min
        ) {
          return preset.id;
        }
      } else if (
        criterion.modifier === CriterionModifier.Between &&
        criterion.value.value === preset.min &&
        criterion.value.value2 === preset.max
      ) {
        return preset.id;
      }
    }
    if (
      criterion.modifier === CriterionModifier.Between ||
      criterion.modifier === CriterionModifier.GreaterThan
    ) {
      return "custom";
    }
    return null;
  })();

  const selected: Option[] = (() => {
    if (!selectedPreset || selectedPreset === "custom") return [];
    const preset = DURATION_PRESETS.find((one) => one.id === selectedPreset);
    return preset
      ? [{ id: preset.id, label: preset.label, className: "duration-preset" }]
      : [];
  })();

  const candidates: Option[] = DURATION_PRESETS.map((preset) => ({
    id: preset.id,
    label: preset.label,
    className: "duration-preset",
  }));

  function onSelectPreset(item: Option): void {
    const preset = DURATION_PRESETS.find((one) => one.id === item.id);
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
    setSliderMin(preset.min);
    setSliderMax(preset.max ?? MAX_DURATION);
    setMinInput(preset.min === 0 ? "0m" : secondsToTimestamp(preset.min));
    setMaxInput(
      preset.max === null ? MAX_LABEL : secondsToTimestamp(preset.max)
    );
    props.setFilter(props.filter.replaceCriteria("duration", [next]));
  }

  function onUnselect(): void {
    setSliderMin(0);
    setSliderMax(MAX_DURATION);
    setMinInput("0m");
    setMaxInput(MAX_LABEL);
    props.setFilter(props.filter.removeCriterion("duration"));
  }

  function parseTimeInput(input: string): number | null {
    const trimmed = input.trim().toLowerCase();
    if (trimmed === "max" || trimmed === MAX_LABEL.toLowerCase()) {
      return MAX_DURATION;
    }
    if (trimmed.indexOf(":") === -1) {
      const minutesOnly = parseFloat(trimmed);
      return Number.isNaN(minutesOnly) ? null : Math.round(minutesOnly * 60);
    }
    const parts = trimmed.split(":").map((part) => parseInt(part, 10));
    if (parts.some(Number.isNaN)) return null;
    const first = parts[0] ?? 0;
    const second = parts[1] ?? 0;
    const third = parts[2] ?? 0;
    if (parts.length === 2) return first * 60 + second;
    if (parts.length === 3) return first * 3600 + second * 60 + third;
    return null;
  }

  function updateFilter(min: number, max: number): void {
    // The whole range is no filter at all.
    if (min === 0 && max >= MAX_DURATION) {
      props.setFilter(props.filter.removeCriterion("duration"));
      return;
    }
    const next = (criterion?.clone() ??
      props.option.makeCriterion()) as DurationCriterion;
    if (max >= MAX_DURATION) {
      next.modifier = CriterionModifier.GreaterThan;
      next.value.value = min;
      next.value.value2 = undefined;
    } else {
      next.modifier = CriterionModifier.Between;
      next.value.value = min;
      next.value.value2 = max;
    }
    props.setFilter(props.filter.replaceCriteria("duration", [next]));
  }

  const debounceUpdateFilter = useDebounce(updateFilter, 300);

  function handleSliderChange(min: number, max: number): void {
    if (min < 0 || max > MAX_DURATION || min >= max) return;
    setSliderMin(min);
    setSliderMax(max);
    setMinInput(min === 0 ? "0m" : secondsToTimestamp(min));
    setMaxInput(max >= MAX_DURATION ? MAX_LABEL : secondsToTimestamp(max));
    debounceUpdateFilter(min, max);
  }

  function handleMinInputBlur(): void {
    const parsed = parseTimeInput(minInput);
    if (parsed !== null && parsed >= 0 && parsed < sliderMax) {
      handleSliderChange(parsed, sliderMax);
    } else {
      setMinInput(sliderMin === 0 ? "0m" : secondsToTimestamp(sliderMin));
    }
  }

  function handleMaxInputBlur(): void {
    const parsed = parseTimeInput(maxInput);
    if (parsed !== null && parsed > sliderMin && parsed <= MAX_DURATION) {
      handleSliderChange(sliderMin, parsed);
    } else {
      setMaxInput(
        sliderMax >= MAX_DURATION ? MAX_LABEL : secondsToTimestamp(sliderMax)
      );
    }
  }

  const customSlider = (
    <DoubleRangeInput
      className="duration-slider"
      minInput={
        <input
          type="text"
          className="duration-label-input"
          value={minInput}
          onChange={(event: { target: { value: string } }) =>
            setMinInput(event.target.value)
          }
          onBlur={handleMinInputBlur}
          onKeyDown={(event: {
            key: string;
            currentTarget: { blur(): void };
          }) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
          placeholder="0:00"
        />
      }
      maxInput={
        <input
          type="text"
          className="duration-label-input"
          value={maxInput}
          onChange={(event: { target: { value: string } }) =>
            setMaxInput(event.target.value)
          }
          onBlur={handleMaxInputBlur}
          onKeyDown={(event: {
            key: string;
            currentTarget: { blur(): void };
          }) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
          placeholder={MAX_LABEL}
        />
      }
      min={0}
      max={MAX_DURATION}
      value={[sliderMin, sliderMax]}
      onChange={([min, max]) =>
        handleSliderChange(snapToStep(min), snapToStep(max))
      }
    />
  );

  return (
    <SidebarListFilter
      title={props.title}
      selected={selected}
      candidates={candidates}
      singleValue
      sectionID="duration"
      onSelect={(item) => onSelectPreset(item)}
      onUnselect={onUnselect}
      preCandidates={selectedPreset === null ? customSlider : undefined}
      preSelected={selectedPreset === null ? undefined : customSlider}
    />
  );
}

/**
 * A scene-set criterion (released/upcoming or the scene state) as a sidebar
 * list: picking a value adds it to the set, unselecting takes it out. The
 * option is looked up on the model, so the scenes list and the performers
 * list share the section over their own option sets.
 */
function MultiOptionSection(props: {
  type: "released" | "scene_state" | "cache" | "library";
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
    if (props.type === "cache") return faHardDrive;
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

/** The data scope: the stored rows only, or the source as well. */
export function CacheSection(props: {
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
}): unknown {
  return <MultiOptionSection type="cache" sectionID="cache" {...props} />;
}

/** The library half: owned, missing, or both when neither is picked. */
export function LibrarySection(props: {
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
}): unknown {
  return <MultiOptionSection type="library" sectionID="library" {...props} />;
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
  /** Draw the window and state sections (the Discover scenes lists). */
  withSceneSets?: boolean;
  /** The cache scope is not the reader's to choose on this list. */
  hideCache?: boolean;
}): unknown {
  const intl = useIntl();
  return (
    <>
      {props.withSceneSets ? (
        <>
          <ReleasedSection filter={props.filter} setFilter={props.setFilter} />
          <SceneStateSection
            filter={props.filter}
            setFilter={props.setFilter}
          />
          <LibrarySection filter={props.filter} setFilter={props.setFilter} />
          {props.hideCache ? null : (
            <CacheSection filter={props.filter} setFilter={props.setFilter} />
          )}
        </>
      ) : null}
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
