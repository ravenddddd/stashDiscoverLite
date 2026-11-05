/**
 * The filter toolbar, React-owned.
 *
 * The markup follows Stash's own `.filtered-list-toolbar` (search group, sort
 * select, page size, display-mode group, zoom slider), which is what the old
 * DOM renderer cloned. Interactions are routed back to the renderer through
 * `tab-controls`; the selection bar itself is still DOM and is bridged into a
 * slot, because it is the next piece to move.
 */
import { t } from "../lib/i18n";
import {
  getTabControlHandlers,
  getTabControls,
  subscribeTabControls,
} from "../state/tab-controls";
import { React, getReactDOMClient, hasReact } from "./react";
import { Icon } from "./icons";

const SEARCH_DEBOUNCE_MS = 250;

export function TabToolbar(): unknown {
  const state = React.useSyncExternalStore(
    subscribeTabControls,
    getTabControls,
    getTabControls
  );
  const [draft, setDraft] = React.useState(state.searchQuery);
  const [composing, setComposing] = React.useState(false);
  const [sortOpen, setSortOpen] = React.useState(false);
  const selectionSlot = React.useRef<HTMLDivElement | null>(null);

  // An external clear (refresh, source change) must reach the input.
  React.useEffect(() => {
    setDraft(state.searchQuery);
  }, [state.searchQuery]);

  // IME: the input keeps the composed text, but the query is only committed
  // after composition ends. That is what the old debounce+composition pair did.
  React.useEffect(() => {
    if (composing || draft === state.searchQuery) return;
    const timer = setTimeout(() => {
      getTabControlHandlers().onSearch?.(draft);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [draft, composing, state.searchQuery]);

  React.useEffect(() => {
    if (state.selecting && selectionSlot.current) {
      getTabControlHandlers().renderSelectionBar?.(selectionSlot.current);
    }
  }, [state.selecting]);

  if (!state.visible) return null;

  const handlers = getTabControlHandlers();
  const isDesc = state.sortDir !== "ASC";

  return (
    <div
      role="toolbar"
      className={
        "filtered-list-toolbar btn-toolbar" +
        (state.selecting ? " is-selecting" : "")
      }
    >
      <div className="clearable-input-group search-term-input">
        <input
          type="text"
          className="clearable-text-field form-control"
          placeholder={t("tab.search.placeholder")}
          value={draft}
          onChange={(event: { currentTarget: { value: string } }) =>
            setDraft(event.currentTarget.value)
          }
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
        />
        {draft ? (
          <button
            type="button"
            className="clearable-text-field-clear btn btn-secondary"
            title={t("tab.search.clear")}
            onClick={() => {
              setDraft("");
              handlers.onSearch?.("");
            }}
          >
            &times;
          </button>
        ) : null}
      </div>

      <div
        role="group"
        className={
          "sort-by-select dropdown btn-group" + (sortOpen ? " show" : "")
        }
      >
        <div className="input-group-prepend">
          <button
            type="button"
            className="dropdown-toggle btn btn-secondary"
            title={t("tab.sort.field")}
            aria-haspopup="true"
            aria-expanded={sortOpen ? "true" : "false"}
            onClick={() => setSortOpen(!sortOpen)}
          >
            {t("tab.sort.date")}
          </button>
        </div>
        <div className={"dropdown-menu" + (sortOpen ? " show" : "")}>
          <button
            type="button"
            className="dropdown-item active"
            onClick={() => setSortOpen(false)}
          >
            {t("tab.sort.date")}
          </button>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          title={isDesc ? t("tab.sort.descending") : t("tab.sort.ascending")}
          onClick={() => handlers.onSortDirection?.(isDesc ? "ASC" : "DESC")}
        >
          <Icon name={isDesc ? "faCaretDown" : "faCaretUp"} />
        </button>
      </div>

      <div className="page-size-selector">
        <select
          className="btn-secondary form-control"
          value={String(state.perPage)}
          onChange={(event: { currentTarget: { value: string } }) =>
            handlers.onPerPage?.(Number.parseInt(event.currentTarget.value, 10))
          }
        >
          {[20, 40, 80].map((size) => (
            <option key={size} value={String(size)}>
              {String(size)}
            </option>
          ))}
        </select>
      </div>

      <button
        type="button"
        className={
          "btn btn-secondary sdr-tabsel-btn" +
          (state.selecting ? " active" : "")
        }
        title={t("tab.select")}
        aria-label={t("tab.select")}
        onClick={() => handlers.onToggleSelect?.()}
      >
        <Icon name="faPenToSquare" />
      </button>

      <button
        type="button"
        className="btn btn-secondary sdr-tab-refresh"
        title={t("tab.refresh.title")}
        onClick={() => handlers.onRefresh?.()}
      >
        {t("tab.refresh")}
      </button>

      {state.selecting ? (
        <div className="sdr-tabsel-slot" ref={selectionSlot} />
      ) : null}

      <div role="group" className="btn-group">
        <button
          type="button"
          className={
            "btn btn-secondary" +
            (state.displayMode === "grid" ? " active" : "")
          }
          title={t("tab.display.grid")}
          onClick={() => handlers.onDisplayMode?.("grid")}
        >
          <Icon name="faThLarge" />
        </button>
        <button
          type="button"
          className={
            "btn btn-secondary" +
            (state.displayMode === "list" ? " active" : "")
          }
          title={t("tab.display.list")}
          onClick={() => handlers.onDisplayMode?.("list")}
        >
          <Icon name="faList" />
        </button>
      </div>

      {state.displayMode !== "list" ? (
        <div className="zoom-slider-container">
          <input
            type="range"
            className="zoom-slider form-control-range"
            min="0"
            max="3"
            value={String(state.zoom)}
            title={t("tab.zoom")}
            onChange={(event: { currentTarget: { value: string } }) =>
              handlers.onZoom?.(Number.parseInt(event.currentTarget.value, 10))
            }
          />
        </div>
      ) : null}
    </div>
  );
}

interface Root {
  render(node: unknown): void;
  unmount(): void;
}

let root: Root | null = null;

export function mountTabToolbar(container: Element): void {
  unmountTabToolbar();
  const client = getReactDOMClient();
  if (!client || !hasReact()) return;
  root = client.createRoot(container);
  root.render(React.createElement(TabToolbar, null));
}

export function unmountTabToolbar(): void {
  if (!root) return;
  root.unmount();
  root = null;
}
