/**
 * The filter toolbar, React-owned.
 *
 * The markup follows Stash's own `.filtered-list-toolbar` (search group, sort
 * select, page size, display-mode group, zoom slider), which is what the old
 * DOM renderer cloned. Interactions are routed back to the renderer through
 * `tab-controls`; the selection bar is a React child of the toolbar.
 */
import { tn, t } from "@/lib/i18n";
import { useTabView } from "@/features/tab/state/tab-view";
import { Button, ButtonToolbar } from "@/native/stash";
import { React } from "@/ui/react";
import { useZoomKeybinds, ZoomSelect } from "@/native/ZoomSlider";
import { ClearableInput } from "@/native/ClearableInput";
import { PageSizeSelector } from "@/native/PageSizeSelector";
import { SortBySelect } from "@/native/SortBySelect";
import { SelectionBar } from "./selection-bar";
import { scanEntity, setSearchQuery, setZoom } from "../controller";
import { changePerPage, changeSort, setReleasedOnly } from "../controller";

const SEARCH_DEBOUNCE_MS = 250;

export function TabToolbar(): unknown {
  const state = useTabView((view) => view.toolbar);
  const [draft, setDraft] = React.useState(state.searchQuery);
  const [composing, setComposing] = React.useState(false);

  useZoomKeybinds({ zoomIndex: state.zoom, onChangeZoom: setZoom });

  // An external clear (refresh, source change) must reach the input.
  React.useEffect(() => {
    setDraft(state.searchQuery);
  }, [state.searchQuery]);

  // IME: the input keeps the composed text, but the query is only committed
  // after composition ends. That is what the old debounce+composition pair did.
  React.useEffect(() => {
    if (composing || draft === state.searchQuery) return;
    const timer = setTimeout(() => {
      setSearchQuery(draft);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [draft, composing, state.searchQuery]);

  if (!state.visible) return null;

  const isDesc = state.sortDir !== "ASC";
  // Until the whole filmography is stored, searching or sorting one page of
  // a date-ordered list would be a lie about the result set.
  const locked = !state.filterable;

  return (
    <ButtonToolbar
      className={
        "filtered-list-toolbar" +
        (state.selecting ? " is-selecting" : "") +
        (locked ? " sdr-toolbar-locked" : "")
      }
    >
      <span
        className={locked ? "sdr-toolbar-lock" : ""}
        aria-disabled={locked || undefined}
        title={locked ? t("tab.filter.locked") : undefined}
      >
        <ClearableInput
          className="search-term-input"
          value={draft}
          setValue={setDraft}
          placeholder={tn("actions.search") + "…"}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
        />

        <SortBySelect
          sortBy="date"
          sortDirection={isDesc ? "desc" : "asc"}
          options={[{ value: "date", messageID: "date" }]}
          onChangeSortBy={() => undefined}
          onChangeSortDirection={() => changeSort(isDesc ? "ASC" : "DESC")}
        />
      </span>

      {locked ? (
        <Button variant="secondary" size="sm" onClick={() => void scanEntity()}>
          {t("tab.scan.button")}
        </Button>
      ) : null}

      <PageSizeSelector
        pageSize={state.perPage}
        setPageSize={(size) => changePerPage(size)}
      />

      {/* The released-only switch: on by default, matching the catalogue's
          own default. Turning it off adds the not-yet-released rows, which
          the cards mark with the preview badge. */}
      <Button
        variant="secondary"
        className="sdr-released-toggle"
        data-sdr-released-toggle=""
        active={state.releasedOnly}
        aria-pressed={state.releasedOnly}
        title={t("tab.toolbar.releasedOnlyHint")}
        onClick={() => void setReleasedOnly(!state.releasedOnly)}
      >
        {t("tab.toolbar.releasedOnly")}
      </Button>

      {state.selecting ? <SelectionBar /> : null}

      <div className="zoom-slider-container">
        <ZoomSelect zoomIndex={state.zoom} onChangeZoom={setZoom} />
      </div>
    </ButtonToolbar>
  );
}
