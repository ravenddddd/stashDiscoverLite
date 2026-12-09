/**
 * Copied from Stash, ui/v2.5/src/components/List/Filters/FilterSidebar.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash; props are typed plainly (the plugin's
 * React shim has no `FC`); the saved-filters section is gone because the
 * ported filter model stores no saved filters; the sidebar's open state is
 * the caller's (`features/filter`), so the header only focuses the search box
 * when it opens. The Esc keybind is kept as native writes it.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
import { Button, Mousetrap, React, useFocus, useIntl } from "../../../stash";
import type { ListFilterModel } from "../../../models/list-filter/filter";
import { SearchTermInput } from "../SearchTermInput";

/** Native `ScreenUtils.isTouch`, inlined: focus is for pointer devices. */
const isTouch = () => window.matchMedia("(pointer: coarse)").matches;

export const FilteredSidebarHeader: (props: {
  sidebarOpen: boolean;
  showEditFilter: () => void;
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
  focus?: [{ current: HTMLInputElement | null }, () => void];
}) => unknown = (props) => {
  const intl = useIntl();
  const localFocus = useFocus();
  const focus = props.focus ?? localFocus;
  const [, setFocus] = focus;

  // Set the focus on the input field when the sidebar is opened
  // Don't do this on touch devices
  React.useEffect(() => {
    if (props.sidebarOpen && !isTouch()) {
      setFocus();
    }
  }, [props.sidebarOpen, setFocus]);

  return (
    <>
      <div className="sidebar-search-container">
        <SearchTermInput
          filter={props.filter}
          onFilterUpdate={props.setFilter}
          focus={focus}
        />
      </div>

      <div>
        <Button
          className="edit-filter-button"
          size="sm"
          onClick={() => props.showEditFilter()}
        >
          {intl.formatMessage({ id: "search_filter.edit_filter" })}
        </Button>
      </div>
    </>
  );
};

export function useFilteredSidebarKeybinds(props: {
  showSidebar: boolean;
  setShowSidebar: (show: boolean) => void;
}): void {
  const { showSidebar, setShowSidebar } = props;
  React.useEffect(() => {
    const onEsc = (event: KeyboardEvent): void => {
      if (showSidebar) {
        setShowSidebar(false);
        event.preventDefault();
      }
    };
    Mousetrap.bind("esc", onEsc);
    return () => {
      Mousetrap.unbind("esc", onEsc);
    };
  }, [showSidebar, setShowSidebar]);
}
