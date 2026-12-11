/**
 * Copied from Stash, ui/v2.5/src/components/List/SortBySelect.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ./stash; no configuration context (sfw mode off,
 * no pinned options); ScreenUtils.isTouch replaced by a media query; the
 * random-sort branch is enabled by the plugin's own callback; a `disabled`
 * state with the reason in `title` (the plugin locks sorting while only one
 * page of a list is stored); an option may carry a plugin `label` instead of
 * a host message id, and a plugin-only key draws the Discover glyph after its
 * label.
 */
import { ClearableInput } from "../Shared/ClearableInput";
import {
  Button,
  ButtonGroup,
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
  Icon,
  InputGroupPrepend,
  OverlayTrigger,
  PatchComponent,
  React,
  Tooltip,
  faCaretDown,
  faCaretUp,
  faRandom,
  faSatelliteDish,
  useFocus,
  useIntl,
} from "../../stash";

interface SortOption {
  value: string;
  messageID: string;
  /**
   * A plugin-supplied label, used instead of Stash's message. The discover
   * lists name their own keys (marked, ranking) and there is no host message
   * to format; the markup stays the native one.
   */
  label?: string;
  /**
   * The plugin's own key rather than one of Stash's. Its row in the menu
   * carries the glyph the filter dialog and sidebar use for the same purpose.
   */
  plugin?: boolean;
}

const isTouch = () => window.matchMedia("(hover: none)").matches;

export const SortBySelect = PatchComponent(
  "SortBySelect",
  (props: {
    className?: string;
    sortBy: string;
    sortDirection: "asc" | "desc";
    options: SortOption[];
    onChangeSortBy: (eventKey: string | null) => void;
    onChangeSortDirection: () => void;
    onReshuffleRandomSort?: () => void;
    disabled?: boolean;
    /** Shown on the toggle: why the control cannot be used. */
    title?: string;
  }) => {
    const intl = useIntl();
    const [filter, setFilter] = React.useState("");
    const focusOnOpen = !isTouch();
    const focusRef = useFocus();
    const [, setFocus] = focusRef;

    const currentSortBy = props.options.find(
      (option) => option.value === props.sortBy
    );
    const labelOf = (option: SortOption): string =>
      option.label ?? intl.formatMessage({ id: option.messageID });

    const sortedOptions = React.useMemo(() => {
      return props.options
        .map((option) => ({ ...option, message: labelOf(option) }))
        .sort((a, b) => a.message.localeCompare(b.message));
    }, [intl, props.options]);

    const filteredOptions = React.useMemo(() => {
      if (!filter) return sortedOptions;
      return sortedOptions.filter((option) =>
        option.message.toLowerCase().includes(filter.toLowerCase())
      );
    }, [sortedOptions, filter]);

    const dropdownItems = React.useMemo(() => {
      return filteredOptions.map((option) => (
        <DropdownItem
          onSelect={props.onChangeSortBy}
          key={option.value}
          className="bg-secondary text-white sort-by-option"
          eventKey={option.value}
          data-value={option.value}
        >
          {option.message}
          {option.plugin ? (
            <Icon className="sdl-plugin-mark" icon={faSatelliteDish} />
          ) : null}
        </DropdownItem>
      ));
    }, [filteredOptions, props.onChangeSortBy]);

    return (
      <Dropdown
        as={ButtonGroup}
        className={`${props.className ?? ""} sort-by-select`}
        onToggle={(open: boolean) => {
          if (focusOnOpen && open) setTimeout(() => setFocus(), 0);
        }}
      >
        <InputGroupPrepend>
          <DropdownToggle
            variant="secondary"
            disabled={props.disabled}
            title={props.title}
          >
            {currentSortBy ? labelOf(currentSortBy) : ""}
          </DropdownToggle>
        </InputGroupPrepend>
        <DropdownMenu className="bg-secondary text-white">
          <div className="sort-by-filter-container">
            <ClearableInput
              placeholder={`${intl.formatMessage({ id: "filter" })}...`}
              value={filter}
              setValue={setFilter}
              focus={focusRef}
            />
          </div>
          {dropdownItems}
        </DropdownMenu>
        <OverlayTrigger
          overlay={
            <Tooltip id="sort-direction-tooltip">
              {props.sortDirection === "asc"
                ? intl.formatMessage({ id: "ascending" })
                : intl.formatMessage({ id: "descending" })}
            </Tooltip>
          }
        >
          <Button
            variant="secondary"
            onClick={props.onChangeSortDirection}
            disabled={props.disabled}
            title={props.title}
          >
            <Icon
              icon={props.sortDirection === "asc" ? faCaretUp : faCaretDown}
            />
          </Button>
        </OverlayTrigger>
        {/* Native's reshuffle: the shuffle's seed is the list's, so the reader
            asks for a new one without leaving the random order. */}
        {props.sortBy === "random" && props.onReshuffleRandomSort ? (
          <OverlayTrigger
            overlay={
              <Tooltip id="sort-reshuffle-tooltip">
                {intl.formatMessage({ id: "actions.reshuffle" })}
              </Tooltip>
            }
          >
            <Button
              variant="secondary"
              onClick={props.onReshuffleRandomSort}
              disabled={props.disabled}
              title={props.title}
              aria-label={intl.formatMessage({ id: "actions.reshuffle" })}
            >
              <Icon icon={faRandom} />
            </Button>
          </OverlayTrigger>
        ) : null}
      </Dropdown>
    );
  }
);
