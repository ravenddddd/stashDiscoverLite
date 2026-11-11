/**
 * The filtered-list toolbar, presentational.
 *
 * Stash's own list toolbar shape (search group, sort select, page size, the
 * released switch and the zoom slider); the tab's extra controls arrive as
 * slots. The injected tab and the Discover performer page both render this,
 * but each wires the props to its own state: the two live in different
 * bundles, so they never share a store.
 */
import type { SceneStateFilter } from "@/config/scene-state";
import { t, tn } from "@/lib/i18n";
import {
  Button,
  ButtonGroup,
  ButtonToolbar,
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
  faCalendarCheck,
  faCaretDown,
  faCaretUp,
  faHardDrive,
  Icon,
  OverlayTrigger,
  Tooltip,
} from "@/native/stash";
import { StateFilterButton } from "@/ui/state-filter-button";
import { ClearableInput } from "@/native/ClearableInput";
import { PageSizeSelector } from "@/native/PageSizeSelector";
import { SortBySelect } from "@/native/SortBySelect";
import { useZoomKeybinds, ZoomSelect } from "@/native/ZoomSlider";
import { React } from "@/ui/react";

const SEARCH_DEBOUNCE_MS = 250;

export function FilteredToolbar(props: {
  search: string;
  onSearch(value: string): void;
  sortDirection: "asc" | "desc";
  onSortDirection(direction: "asc" | "desc"): void;
  perPage: number;
  onPerPage(size: number): void;
  zoom: number;
  onZoom(zoom: number): void;
  /** The result set cannot be filtered yet (one page of a date list). */
  locked?: boolean;
  selecting?: boolean;
  /** Hide the date sort (a ranking's own order is the sort). */
  showSort?: boolean;
  /** The sort key in use, when it is not the native `date`. */
  sortBy?: string;
  /**
   * Sort keys the plugin names itself (the native select only formats Stash's
   * own message ids). Provided, the toolbar draws the same dropdown with
   * these labels; omitted, it draws Stash's `SortBySelect`.
   */
  sortOptions?: Array<{ value: string; label: string }>;
  onSortBy?(value: string): void;
  /** Hide the released switch (a surface that is not date-windowed). */
  showReleased?: boolean;
  /** Cache-only at the page layer; the button appears only when wired. */
  cacheOnly?: boolean;
  onCacheOnly?(on: boolean): void;
  /**
   * The list is cache-only by nature (it reads stored rows and never asks a
   * source), so the switch is drawn on and disabled — a fact about the list,
   * not a control. The tooltip says why it cannot be turned off; a surface
   * with a more specific reason passes its own sentence.
   */
  cacheOnlyLocked?: boolean;
  cacheOnlyLockedHint?: string;
  releasedOnly: boolean;
  onReleasedOnly(on: boolean): void;
  /** A surface-specific control, e.g. the tab's "scan" button. */
  extra?: unknown;
  /** The tri-state scene filter: normal, wanted or ignored. */
  sceneState?: SceneStateFilter;
  onSceneState?(next: SceneStateFilter): void;
  /** The entity's source switch, drawn after the page size. */
  sourceSwitch?: unknown;
  /** The tab's multi-select bar, when selection mode is on. */
  selection?: unknown;
  /**
   * A quiet fact about the list, drawn at the far right of the row: how many
   * rows are stored here and when the head was last read. It describes the
   * list, not the controls beside it, and it is the last thing to give way on
   * a narrow screen.
   */
  status?: unknown;
}): unknown {
  const [draft, setDraft] = React.useState(props.search);
  const [composing, setComposing] = React.useState(false);

  useZoomKeybinds({ zoomIndex: props.zoom, onChangeZoom: props.onZoom });

  // An external clear (refresh, source change) must reach the input.
  React.useEffect(() => {
    setDraft(props.search);
  }, [props.search]);

  // IME: the input keeps the composed text, but the query is only committed
  // after composition ends. That is what the old debounce+composition pair did.
  React.useEffect(() => {
    if (composing || draft === props.search) return;
    const timer = setTimeout(() => props.onSearch(draft), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [draft, composing, props.search]);

  const locked = props.locked === true;
  // The lock is two facts, not one: the search box and the sort select are
  // each disabled, and each says why. Stash's toolbar keeps both as direct
  // children of the flex row, and so does this one.
  const lockTitle = locked ? t("tab.filter.locked") : undefined;
  // The released filter's word is its state, in every place it appears: the
  // toolbar button, the session button and the settings row.
  const releasedLabel = props.releasedOnly
    ? t("released.hidden")
    : t("released.shown");
  const cacheLockedLabel = props.cacheOnlyLockedHint ?? t("dp.cache.locked");

  return (
    <ButtonToolbar
      className={
        "filtered-list-toolbar" + (props.selecting ? " is-selecting" : "")
      }
    >
      <ClearableInput
        className="search-term-input"
        value={draft}
        setValue={setDraft}
        placeholder={tn("actions.search") + "…"}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)}
        disabled={locked}
        title={lockTitle}
      />

      {props.showSort === false ? null : props.sortOptions ? (
        <Dropdown as={ButtonGroup} className="sort-by-select">
          <DropdownToggle variant="secondary">
            {
              props.sortOptions.find((option) => option.value === props.sortBy)
                ?.label
            }
          </DropdownToggle>
          <DropdownMenu>
            {props.sortOptions.map((option) => (
              <DropdownItem
                key={option.value}
                active={option.value === props.sortBy}
                onClick={() => props.onSortBy?.(option.value)}
              >
                {option.label}
              </DropdownItem>
            ))}
          </DropdownMenu>
          <Button
            variant="secondary"
            onClick={() =>
              props.onSortDirection(
                props.sortDirection === "desc" ? "asc" : "desc"
              )
            }
          >
            <Icon
              icon={props.sortDirection === "desc" ? faCaretDown : faCaretUp}
            />
          </Button>
        </Dropdown>
      ) : (
        <SortBySelect
          sortBy="date"
          sortDirection={props.sortDirection}
          options={[{ value: "date", messageID: "date" }]}
          onChangeSortBy={() => undefined}
          onChangeSortDirection={() =>
            props.onSortDirection(
              props.sortDirection === "desc" ? "asc" : "desc"
            )
          }
          disabled={locked}
          title={lockTitle}
        />
      )}

      {props.extra}

      <PageSizeSelector
        pageSize={props.perPage}
        setPageSize={(size) => props.onPerPage(size)}
      />

      {props.sourceSwitch}

      {/* The released-only switch: on by default, matching the catalogue's
          own default. Turning it off adds the not-yet-released rows, which
          the cards mark with the preview badge. Icon-only, pressed shown by
          the variant (a primary fill); the tooltip carries the words. */}
      {props.showReleased === false ? null : (
        <OverlayTrigger
          overlay={<Tooltip id="sdr-released-tooltip">{releasedLabel}</Tooltip>}
        >
          <Button
            variant={props.releasedOnly ? "primary" : "secondary"}
            className="sdr-released-toggle"
            data-sdr-released-toggle=""
            aria-pressed={props.releasedOnly}
            aria-label={releasedLabel}
            onClick={() => props.onReleasedOnly(!props.releasedOnly)}
          >
            <Icon icon={faCalendarCheck} />
          </Button>
        </OverlayTrigger>
      )}

      {props.cacheOnlyLocked ? (
        // A disabled Bootstrap button swallows pointer events, so the tooltip
        // hangs on this wrapper instead of the button itself.
        <OverlayTrigger
          overlay={
            <Tooltip id="sdr-cache-locked-tip">{cacheLockedLabel}</Tooltip>
          }
        >
          <span className="sdr-locked-toggle">
            <Button
              variant="primary"
              className="sdr-cache-toggle"
              data-sdr-cache-toggle=""
              aria-pressed={true}
              aria-label={cacheLockedLabel}
              disabled
            >
              <Icon icon={faHardDrive} />
            </Button>
          </span>
        </OverlayTrigger>
      ) : props.cacheOnly !== undefined && props.onCacheOnly ? (
        <OverlayTrigger
          overlay={
            <Tooltip id="sdr-cache-tooltip">
              {t(props.cacheOnly ? "dp.cache.on" : "dp.cache.off")}
            </Tooltip>
          }
        >
          <Button
            variant={props.cacheOnly ? "primary" : "secondary"}
            className="sdr-cache-toggle"
            data-sdr-cache-toggle=""
            aria-pressed={props.cacheOnly}
            aria-label={t(props.cacheOnly ? "dp.cache.on" : "dp.cache.off")}
            onClick={() => props.onCacheOnly?.(!props.cacheOnly)}
          >
            <Icon icon={faHardDrive} />
          </Button>
        </OverlayTrigger>
      ) : null}

      {props.sceneState && props.onSceneState ? (
        <StateFilterButton
          state={props.sceneState}
          onSelect={props.onSceneState}
        />
      ) : null}

      {props.selection}

      <div className="zoom-slider-container">
        <ZoomSelect zoomIndex={props.zoom} onChangeZoom={props.onZoom} />
      </div>

      {/* Stash's own muted text colour: the line is a note beside the
          controls, and native's secondary text is what "quiet" means here. */}
      {props.status ? (
        <span className="sdr-toolbar-status text-muted">{props.status}</span>
      ) : null}
    </ButtonToolbar>
  );
}
