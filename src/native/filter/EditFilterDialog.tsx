// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * Copied from Stash, ui/v2.5/src/components/List/EditFilterDialog.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash and ./; props are typed plainly; the
 * saved-filter half (load/save dialogs, pinned criteria, the UI config they
 * live in) is gone because the plugin stores no filters. Stash's `Accordion`
 * is replaced by one `Collapse` per option — the behaviour is the same, one
 * editor open at a time — because the bridge does not expose Accordion.
 * `lodash.cloneDeep` is the criterion's own `clone()`; the criteria are plain
 * data and the model already knows how to copy them.
 */
import {
  Button,
  faChevronDown,
  faChevronRight,
  faFilter,
  faTimes,
  FormControl,
  Icon,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  React,
  useFocus,
  useIntl,
} from "../stash";
import type { Criterion, CriterionOption } from "./criterion";
import { criterionName } from "./criterion";
import type { IEntityResults } from "./CriterionEditor";
import { CriterionEditor } from "./CriterionEditor";
import type { ListFilterModel } from "./filter";
import { FilterTags } from "./FilterTags";
import { SearchTermInput } from "./SearchTermInput";

/**
 * The search box in the header narrows the option list; the one in the body
 * edits the filter's search term.
 */
function CriterionOptionList(props: {
  appliedTypes: string[];
  currentType: string | undefined;
  criterion: Criterion | undefined;
  options: CriterionOption[];
  entityResults: IEntityResults;
  /**
   * A host's own editor for a criterion the plugin's controls draw (the
   * performers page's gender bucket); undefined keeps the ported editor.
   */
  renderCriterion?: (
    criterion: Criterion,
    setCriterion: (c: Criterion) => void
  ) => unknown;
  /** A mark after a criterion's name (the plugin's own fields wear one). */
  renderOptionMark?: (option: CriterionOption) => unknown;
  onToggle: (option: CriterionOption) => void;
  onRemove: (type: string) => void;
  onCriterionChanged: (c: Criterion) => void;
}): unknown {
  const intl = useIntl();

  return (
    <div className="criterion-list">
      {props.options.map((option) => {
        const open = props.currentType === option.type;
        // Stash's row is an `Accordion.Toggle`: a div carrying the header
        // class, the label in a `mr-auto` span, the actions beside it. A real
        // <button> takes the browser's own chrome (a bordered white box),
        // which is what the port looked like before this was copied.
        return (
          <div className="card" data-type={option.type} key={option.type}>
            <div
              className="filter-item-header"
              role="button"
              tabIndex={0}
              aria-expanded={open}
              onClick={() => props.onToggle(option)}
              onKeyDown={(event: { key: string }) => {
                if (event.key === "Enter" || event.key === " ") {
                  props.onToggle(option);
                }
              }}
            >
              <span className="mr-auto">
                <Icon
                  className="collapse-icon fa-fw"
                  icon={open ? faChevronDown : faChevronRight}
                />
                {criterionName(intl, option)}
                {props.renderOptionMark?.(option)}
              </span>
              {props.appliedTypes.includes(option.type) ? (
                <Button
                  className="remove-criterion-button"
                  variant="minimal"
                  onClick={(event: { stopPropagation(): void }) => {
                    event.stopPropagation();
                    props.onRemove(option.type);
                  }}
                >
                  <Icon icon={faTimes} />
                </Button>
              ) : null}
            </div>
            {open && props.criterion ? (
              <div className="card-body">
                {props.renderCriterion?.(
                  props.criterion,
                  props.onCriterionChanged
                ) ?? (
                  <CriterionEditor
                    criterion={props.criterion}
                    setCriterion={props.onCriterionChanged}
                    entityResults={props.entityResults}
                  />
                )}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function EditFilterDialog(props: {
  filter: ListFilterModel;
  editingCriterion?: string;
  onApply: (filter: ListFilterModel) => void;
  onCancel: () => void;
  entityResults: IEntityResults;
  renderCriterion?: (
    criterion: Criterion,
    setCriterion: (c: Criterion) => void
  ) => unknown;
  /** A mark after a criterion's name (the plugin's own fields wear one). */
  renderOptionMark?: (option: CriterionOption) => unknown;
  /** Criterion types this surface does not offer (a locked list switch). */
  hiddenTypes?: string[];
}): unknown {
  const intl = useIntl();

  const [searchValue, setSearchValue] = React.useState("");
  const [currentFilter, setCurrentFilter] = React.useState<ListFilterModel>(
    () => props.filter.clone()
  );
  const [criterion, setCriterion] = React.useState<Criterion | undefined>(
    undefined
  );
  const [searchRef, setSearchFocus] = useFocus();

  // Open the option the caller asked for (a filter tag's click).
  const [openedEditor, setOpenedEditor] = React.useState(false);
  React.useEffect(() => {
    if (openedEditor || !props.editingCriterion) return;
    const option = currentFilter.options.criterionOptions.find(
      (candidate) => candidate.type === props.editingCriterion
    );
    if (!option) return;
    const existing = currentFilter
      .criteriaFor(option.type)
      .find((candidate) => candidate.criterionOption.type === option.type);
    setCriterion(existing ?? currentFilter.makeCriterion(option.type));
    setOpenedEditor(true);
  }, [currentFilter, openedEditor, props.editingCriterion]);

  const { criteria } = currentFilter;

  const options = React.useMemo(() => {
    const all = currentFilter.options.criterionOptions.filter(
      (option) => !option.hidden && !props.hiddenTypes?.includes(option.type)
    );
    const sorted = [...all].sort((a, b) =>
      criterionName(intl, a).localeCompare(criterionName(intl, b))
    );
    const term = searchValue.trim().toLowerCase();
    if (!term) return sorted;
    return sorted.filter((option) =>
      criterionName(intl, option).toLowerCase().includes(term)
    );
  }, [currentFilter, intl, searchValue]);

  function onToggle(option: CriterionOption): void {
    if (criterion?.criterionOption.type === option.type) {
      setCriterion(undefined);
      return;
    }
    const existing = criteria.find(
      (candidate) => candidate.criterionOption.type === option.type
    );
    setCriterion(existing ?? currentFilter.makeCriterion(option.type));
  }

  function replaceCriterion(next: Criterion): void {
    const newFilter = currentFilter.clone();
    if (!next.isValid()) {
      newFilter.criteria = criteria.filter(
        (candidate) =>
          candidate.criterionOption.type !== next.criterionOption.type
      );
    } else {
      let found = false;
      newFilter.criteria = criteria.map((candidate) => {
        if (candidate.criterionOption.type === next.criterionOption.type) {
          found = true;
          return next;
        }
        return candidate;
      });
      if (!found) newFilter.criteria.push(next);
    }
    setCurrentFilter(newFilter);
    setCriterion(next);
  }

  function removeCriterion(next: Criterion): void {
    const newFilter = currentFilter.clone();
    newFilter.criteria = criteria.filter(
      (candidate) => candidate.getId() !== next.getId()
    );
    setCurrentFilter(newFilter);
    if (criterion?.getId() === next.getId()) setCriterion(undefined);
  }

  return (
    <Modal
      show
      onHide={() => props.onCancel()}
      className="edit-filter-dialog sdl-filter-dialog"
    >
      <ModalHeader>
        <div>{intl.formatMessage({ id: "search_filter.edit_filter" })}</div>
        <FormControl
          className="btn-secondary search-input"
          onChange={(e: { target: { value: string } }) =>
            setSearchValue(e.target.value)
          }
          value={searchValue}
          placeholder={`${intl.formatMessage({ id: "actions.search" })}…`}
          ref={searchRef}
        />
      </ModalHeader>
      <ModalBody>
        <div
          className={`dialog-content${criterion ? " criterion-selected" : ""}`}
        >
          <div className="search-term-row">
            <span>
              {intl.formatMessage({ id: "search_filter.search_term" })}
            </span>
            <SearchTermInput
              filter={currentFilter}
              onFilterUpdate={setCurrentFilter}
              focus={[searchRef, setSearchFocus]}
            />
          </div>
          <CriterionOptionList
            appliedTypes={criteria.map(
              (candidate) => candidate.criterionOption.type
            )}
            currentType={criterion?.criterionOption.type}
            criterion={criterion}
            options={options}
            entityResults={props.entityResults}
            renderCriterion={props.renderCriterion}
            renderOptionMark={props.renderOptionMark}
            onToggle={onToggle}
            onRemove={(type) => {
              const target = criteria.find(
                (candidate) => candidate.criterionOption.type === type
              );
              if (target) removeCriterion(target);
            }}
            onCriterionChanged={replaceCriterion}
          />
          {criteria.length > 0 ? (
            <div>
              <FilterTags
                criteria={criteria}
                onEditCriterion={(c) => {
                  const option = currentFilter.options.criterionOptions.find(
                    (candidate) => candidate.type === c.criterionOption.type
                  );
                  if (option) onToggle(option);
                }}
                onRemoveCriterion={(c) => removeCriterion(c)}
                onRemoveAll={() => {
                  const newFilter = currentFilter.clone();
                  newFilter.criteria = [];
                  setCurrentFilter(newFilter);
                }}
              />
            </div>
          ) : null}
        </div>
      </ModalBody>
      <ModalFooter>
        <div>
          <Button variant="secondary" onClick={() => props.onCancel()}>
            {intl.formatMessage({ id: "actions.cancel" })}
          </Button>
          <Button onClick={() => props.onApply(currentFilter)}>
            {intl.formatMessage({ id: "actions.apply" })}
          </Button>
        </div>
      </ModalFooter>
    </Modal>
  );
}
