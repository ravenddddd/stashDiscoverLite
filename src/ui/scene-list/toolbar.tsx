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
  ButtonToolbar,
  faBox,
  faCalendarCheck,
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

/**
 * One icon-only filter switch: the released, cache and library halves all
 * draw the same shape — pressed means primary, the tooltip carries the words.
 */
function FilterToggle(props: {
  id: string;
  dataAttr: string;
  icon: unknown;
  label: string;
  pressed: boolean;
  onClick(): void;
}): unknown {
  return (
    <OverlayTrigger overlay={<Tooltip id={props.id}>{props.label}</Tooltip>}>
      <Button
        variant={props.pressed ? "primary" : "secondary"}
        className="sdl-toggle-btn"
        {...{ [props.dataAttr]: "" }}
        aria-pressed={props.pressed}
        aria-label={props.label}
        onClick={props.onClick}
      >
        <Icon icon={props.icon} />
      </Button>
    </OverlayTrigger>
  );
}

export function FilteredToolbar(props: {
  search: string;
  onSearch(value: string): void;
  /**
   * Submit on Enter instead of searching as the reader types. The search
   * mode's box asks the source, so one term is one request — not one per
   * keystroke.
   */
  manual?: boolean;
  /** The submitted term; only meaningful with `manual`. */
  onSubmit?(value: string): void;
  sortDirection: "asc" | "desc";
  onSortDirection(direction: "asc" | "desc"): void;
  perPage: number;
  onPerPage(size: number): void;
  zoom: number;
  onZoom(zoom: number): void;
  /** The result set cannot be filtered yet (one page of a date list). */
  locked?: boolean;
  /** Hide the date sort (a ranking's own order is the sort). */
  showSort?: boolean;
  /** The sort key in use (config/sort). */
  sortBy?: string;
  /** The keys the control offers: Stash's own message ids, or plugin labels. */
  sortOptions?: Array<{ value: string; messageID?: string; label?: string }>;
  onSortBy?(value: string): void;
  /**
   * Draws Stash's reshuffle button beside the direction arrow while the sort
   * is `random`: a new shuffle seed, same key.
   */
  onReshuffleSort?(): void;
  /**
   * Whether the sort control is locked. Defaults to the list's own lock; a
   * paged list that can sort from the store passes false while its search box
   * stays locked.
   */
  sortLocked?: boolean;
  /**
   * Whether the search box is locked. Defaults to the list's own lock; a tab
   * whose search reads the store passes false.
   */
  searchLocked?: boolean;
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
  /** Whether scenes the library already owns are in the list. */
  includeOwned?: boolean;
  onIncludeOwned?(on: boolean): void;
  /** A surface-specific control, e.g. the tab's "scan" button. */
  extra?: unknown;
  /**
   * A surface's own filter group, drawn before the scene filters with a
   * divider between the two. The performers page puts its library/gender/trans
   * controls here.
   */
  filters?: unknown;
  /**
   * The filter button, drawn beside the search box the way Stash draws its
   * own. The caller owns the count and the dialog it opens.
   */
  filterButton?: unknown;
  /** The tri-state scene filter; null means no state filter is applied. */
  sceneState?: SceneStateFilter | null;
  onSceneState?(next: SceneStateFilter): void;
  /** The entity's source switch, drawn after the page size. */
  sourceSwitch?: unknown;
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
  // A manual box commits nothing while typing; Enter is the commit.
  React.useEffect(() => {
    if (props.manual || composing || draft === props.search) return;
    const timer = setTimeout(() => props.onSearch(draft), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [draft, composing, props.manual, props.search]);

  // Enter while an IME is composing picks a candidate; it is not a submit.
  const submit = (): void => {
    if (composing) return;
    props.onSubmit?.(draft);
  };

  // Clearing the box is a submit of nothing: a manual list takes its results
  // away rather than leaving them under an empty field.
  const setDraftValue = (value: string): void => {
    setDraft(value);
    if (props.manual && !value && draft) props.onSubmit?.("");
  };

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
  const ownedLabel = t(
    props.includeOwned ? "dp.owned.shown" : "dp.owned.hidden"
  );

  return (
    <ButtonToolbar className="filtered-list-toolbar sdl-list-toolbar">
      <ClearableInput
        className="search-term-input"
        value={draft}
        setValue={setDraftValue}
        placeholder={tn("actions.search") + "…"}
        onEnter={props.onSubmit ? submit : undefined}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)}
        disabled={props.searchLocked ?? locked}
        title={props.searchLocked === false ? undefined : lockTitle}
      />

      {props.filterButton}

      {props.showSort === false ? null : (
        <SortBySelect
          sortBy={props.sortBy ?? "date"}
          sortDirection={props.sortDirection}
          options={
            props.sortOptions?.length
              ? props.sortOptions.map((option) => ({
                  value: option.value,
                  messageID: option.messageID ?? "",
                  label: option.label,
                }))
              : [{ value: "date", messageID: "date" }]
          }
          onChangeSortBy={(value) => props.onSortBy?.(String(value ?? ""))}
          onReshuffleRandomSort={props.onReshuffleSort}
          onChangeSortDirection={() =>
            props.onSortDirection(
              props.sortDirection === "desc" ? "asc" : "desc"
            )
          }
          disabled={props.sortLocked ?? locked}
          title={props.sortLocked === false ? undefined : lockTitle}
        />
      )}

      {props.extra}

      <PageSizeSelector
        pageSize={props.perPage}
        setPageSize={(size) => props.onPerPage(size)}
      />

      {props.sourceSwitch}

      {/* A surface's own filters come first; the divider separates them from
          the scene filters that follow. */}
      {props.filters}
      {props.filters ? (
        <span className="sdl-filter-divider" aria-hidden="true" />
      ) : null}

      {/* The released-only switch: on by default, matching the catalogue's
          own default. Turning it off adds the not-yet-released rows, which
          the cards mark with the preview badge. Icon-only, pressed shown by
          the variant (a primary fill); the tooltip carries the words. */}
      {props.showReleased === false ? null : (
        <FilterToggle
          id="sdl-released-tooltip"
          dataAttr="data-sdl-released-toggle"
          icon={faCalendarCheck}
          label={releasedLabel}
          pressed={props.releasedOnly}
          onClick={() => props.onReleasedOnly(!props.releasedOnly)}
        />
      )}

      {props.cacheOnlyLocked ? (
        // A disabled Bootstrap button swallows pointer events, so the tooltip
        // hangs on this wrapper instead of the button itself.
        <OverlayTrigger
          overlay={
            <Tooltip id="sdl-cache-locked-tip">{cacheLockedLabel}</Tooltip>
          }
        >
          <span className="sdl-locked-toggle">
            <Button
              variant="primary"
              className="sdl-toggle-btn"
              data-sdl-cache-toggle=""
              aria-pressed={true}
              aria-label={cacheLockedLabel}
              disabled
            >
              <Icon icon={faHardDrive} />
            </Button>
          </span>
        </OverlayTrigger>
      ) : props.cacheOnly !== undefined && props.onCacheOnly ? (
        <FilterToggle
          id="sdl-cache-tooltip"
          dataAttr="data-sdl-cache-toggle"
          icon={faHardDrive}
          label={t(props.cacheOnly ? "dp.cache.on" : "dp.cache.off")}
          pressed={props.cacheOnly}
          onClick={() => props.onCacheOnly?.(!props.cacheOnly)}
        />
      ) : null}

      {/* The library half, as a quick switch: off is the list of what the
          library lacks, on adds the rows it already owns. */}
      {props.onIncludeOwned ? (
        <FilterToggle
          id="sdl-owned-tooltip"
          dataAttr="data-sdl-owned-toggle"
          icon={faBox}
          label={ownedLabel}
          pressed={props.includeOwned === true}
          onClick={() => props.onIncludeOwned?.(!props.includeOwned)}
        />
      ) : null}

      {props.sceneState && props.onSceneState ? (
        <StateFilterButton
          state={props.sceneState}
          onSelect={props.onSceneState}
        />
      ) : null}

      <div className="zoom-slider-container">
        <ZoomSelect zoomIndex={props.zoom} onChangeZoom={props.onZoom} />
      </div>

      {/* Stash's own muted text colour: the line is a note beside the
          controls, and native's secondary text is what "quiet" means here. */}
      {props.status ? (
        <span className="sdl-toolbar-status text-muted">{props.status}</span>
      ) : null}
    </ButtonToolbar>
  );
}
