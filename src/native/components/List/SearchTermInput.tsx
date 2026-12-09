/**
 * Copied from Stash, ui/v2.5/src/components/List/ListFilter.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: the file that held it (ListFilter.tsx) also carries Stash's
 * page-size selector, which this plugin already had as a standalone port
 * (`components/List/PageSizeSelector.tsx`); only `SearchTermInput` and its
 * debounce hook are copied here. Imports from ../stash. The `/` keybind is
 * reworked to bind once per mount; unlike upstream the input does not reset
 * the page itself — the host's reload-first-page does.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
import { Mousetrap, React, useDebounce, useFocus, useIntl } from "../../stash";
import { ClearableInput } from "../Shared/ClearableInput";
import type { ListFilterModel } from "../../models/list-filter/filter";

export function useDebouncedSearchInput(
  filter: ListFilterModel,
  setFilter: (filter: ListFilterModel) => void
): { searchCallback: (value: string) => void; onClear: () => void } {
  const callback = React.useCallback(
    (value: string) => {
      setFilter(filter.setSearchTerm(value));
    },
    [filter, setFilter]
  );

  const onClear = React.useCallback(() => callback(""), [callback]);
  const searchCallback = useDebounce(callback, 500);

  return { searchCallback, onClear };
}

export function SearchTermInput(props: {
  filter: ListFilterModel;
  onFilterUpdate: (newFilter: ListFilterModel) => void;
  focus?: [{ current: HTMLInputElement | null }, () => void];
}): unknown {
  const intl = useIntl();
  const [localInput, setLocalInput] = React.useState(props.filter.searchTerm);

  const localFocus = useFocus();
  const focus = props.focus ?? localFocus;
  const setQueryFocus = focus[1];

  React.useEffect(() => {
    setLocalInput(props.filter.searchTerm);
  }, [props.filter.searchTerm]);

  const { searchCallback, onClear } = useDebouncedSearchInput(
    props.filter,
    props.onFilterUpdate
  );

  // The focus function is new on every render; the binding is not. One
  // binding per mount, removed by its own callback: the sidebar's box and the
  // dialog's box can be mounted together, and a key-wide unbind would remove
  // the other one (and the host's own handler with it).
  const focusRef = React.useRef(setQueryFocus);
  focusRef.current = setQueryFocus;
  React.useEffect(() => {
    const onSlash = (event: KeyboardEvent): void => {
      focusRef.current();
      event.preventDefault();
    };
    Mousetrap.bind("/", onSlash);
    return () => {
      Mousetrap.unbind("/", onSlash);
    };
  }, []);

  function onSetQuery(value: string): void {
    setLocalInput(value);
    if (!value) onClear();
    searchCallback(value);
  }

  return (
    <ClearableInput
      className="search-term-input"
      focus={focus}
      value={localInput}
      setValue={onSetQuery}
      placeholder={`${intl.formatMessage({ id: "actions.search" })}…`}
    />
  );
}
