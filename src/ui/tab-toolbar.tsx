// biome-ignore-all lint/security/noDangerouslySetInnerHtml: every icon is a
// static SVG string defined in this file; no user content ever reaches it.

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

const CARET_ICON =
  '<svg data-prefix="fas" data-icon="caret-down" class="svg-inline--fa fa-caret-down fa-icon" role="img" viewBox="0 0 320 512" aria-hidden="true"><path fill="currentColor" d="M140.3 376.8c12.6 10.2 31.1 9.5 42.8-2.2l128-128c9.2-9.2 11.9-22.9 6.9-34.9S301.4 192 288.5 192l-256 0c-12.9 0-24.6 7.8-29.6 19.8S.7 237.5 9.9 246.6l128 128 2.4 2.2z"></path></svg>';

const GRID_ICON =
  '<svg data-prefix="fas" data-icon="table-cells-large" class="svg-inline--fa fa-table-cells-large fa-icon" role="img" viewBox="0 0 448 512" aria-hidden="true"><path fill="currentColor" d="M384 96l-128 0 0 128 128 0 0-128zm64 128l0 192c0 35.3-28.7 64-64 64L64 480c-35.3 0-64-28.7-64-64L0 96C0 60.7 28.7 32 64 32l320 0c35.3 0 64 28.7 64 64l0 128zM64 288l0 128 128 0 0-128-128 0zm128-64l0-128-128 0 0 128 128 0zm64 64l0 128 128 0 0-128-128 0z"></path></svg>';

const LIST_ICON =
  '<svg data-prefix="fas" data-icon="list" class="svg-inline--fa fa-list fa-icon" role="img" viewBox="0 0 512 512" aria-hidden="true"><path fill="currentColor" d="M40 48C26.7 48 16 58.7 16 72l0 48c0 13.3 10.7 24 24 24l48 0c13.3 0 24-10.7 24-24l0-48c0-13.3-10.7-24-24-24L40 48zM192 64c-17.7 0-32 14.3-32 32s14.3 32 32 32l288 0c17.7 0 32-14.3 32-32s-14.3-32-32-32L192 64zm0 160c-17.7 0-32 14.3-32 32s14.3 32 32 32l288 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l-288 0zm0 160c-17.7 0-32 14.3-32 32s14.3 32 32 32l288 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l-288 0zM16 232l0 48c0 13.3 10.7 24 24 24l48 0c13.3 0 24-10.7 24-24l0-48c0-13.3-10.7-24-24-24l-48 0c-13.3 0-24 10.7-24 24zM40 368c-13.3 0-24 10.7-24 24l0 48c0 13.3 10.7 24 24 24l48 0c13.3 0 24-10.7 24-24l0-48c0-13.3-10.7-24-24-24l-48 0z"></path></svg>';

const EDIT_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.5 3H5.5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-6.5"/><path d="M17.6 3.6l2.8 2.8L11.6 15l-3.7.9.9-3.7z"/></svg>';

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
  const caret = isDesc
    ? CARET_ICON
    : CARET_ICON.replace("<svg ", '<svg style="transform:rotate(180deg)" ');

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
          dangerouslySetInnerHTML={{ __html: caret }}
        />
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
        dangerouslySetInnerHTML={{ __html: EDIT_ICON }}
      />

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
          dangerouslySetInnerHTML={{ __html: GRID_ICON }}
        />
        <button
          type="button"
          className={
            "btn btn-secondary" +
            (state.displayMode === "list" ? " active" : "")
          }
          title={t("tab.display.list")}
          onClick={() => handlers.onDisplayMode?.("list")}
          dangerouslySetInnerHTML={{ __html: LIST_ICON }}
        />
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
