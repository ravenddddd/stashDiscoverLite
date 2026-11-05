/**
 * The filter toolbar, React-owned.
 *
 * The markup follows Stash's own `.filtered-list-toolbar` (search group, sort
 * select, page size, display-mode group, zoom slider), which is what the old
 * DOM renderer cloned. Interactions are routed back to the renderer through
 * `tab-controls`; the selection bar itself is still DOM and is bridged into a
 * slot, because it is the next piece to move.
 */
import { t } from "../../../lib/i18n";
import {
  getTabControlHandlers,
  getTabControls,
  subscribeTabControls,
} from "../state/tab-controls";
import { React, getReactDOMClient, hasReact } from "../../../ui/react";
import { useZoomKeybinds } from "../../../native/ZoomSlider";
import { ListViewButtonGroup } from "../../../native/ListViewOptions";
import { ClearableInput } from "../../../native/ClearableInput";
import { PageSizeSelector } from "../../../native/PageSizeSelector";
import { SortBySelect } from "../../../native/SortBySelect";

const SEARCH_DEBOUNCE_MS = 250;

export function TabToolbar(): unknown {
  const state = React.useSyncExternalStore(
    subscribeTabControls,
    getTabControls,
    getTabControls
  );
  const [draft, setDraft] = React.useState(state.searchQuery);
  const [composing, setComposing] = React.useState(false);
  const selectionSlot = React.useRef<HTMLDivElement | null>(null);

  useZoomKeybinds({
    zoomIndex: state.zoom,
    onChangeZoom: (zoom) => getTabControlHandlers().onZoom?.(zoom),
  });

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
      <ClearableInput
        className="search-term-input"
        value={draft}
        setValue={setDraft}
        placeholder={t("tab.search.placeholder")}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)}
      />

      <SortBySelect
        sortBy="date"
        sortDirection={isDesc ? "desc" : "asc"}
        options={[{ value: "date", messageID: "date" }]}
        onChangeSortBy={() => undefined}
        onChangeSortDirection={() =>
          handlers.onSortDirection?.(isDesc ? "ASC" : "DESC")
        }
      />

      <PageSizeSelector
        pageSize={state.perPage}
        setPageSize={(size) => handlers.onPerPage?.(size)}
      />

      {state.selecting ? (
        <div className="sdr-tabsel-slot" ref={selectionSlot} />
      ) : null}

      <ListViewButtonGroup
        displayMode={state.displayMode}
        displayModeOptions={["grid", "list"]}
        onSetDisplayMode={(mode) =>
          handlers.onDisplayMode?.(mode as "grid" | "list")
        }
        zoomIndex={state.zoom}
        onSetZoom={(zoom) => handlers.onZoom?.(zoom)}
      />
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
