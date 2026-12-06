// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The filter sidebar's header and footer: the chrome both surfaces share.
 *
 * The header carries the search term and the "edit filter" button; the footer
 * names the rows on screen and closes the pane. Neither knows what sections
 * sit between them, so the filter kit can draw them for any list.
 */
import type { ListFilterModel } from "@/native/filter/filter";
import { SearchTermInput } from "@/native/filter/SearchTermInput";
import { Button, React, useIntl } from "@/native/stash";

export function SceneFilterHeader(props: {
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
  onEditFilter: () => void;
}): unknown {
  const intl = useIntl();

  return (
    <>
      <div className="sidebar-search-container">
        <SearchTermInput
          filter={props.filter}
          onFilterUpdate={props.setFilter}
        />
      </div>
      <div>
        <Button
          className="edit-filter-button"
          size="sm"
          onClick={() => props.onEditFilter()}
        >
          {intl.formatMessage({ id: "search_filter.edit_filter" })}
        </Button>
      </div>
    </>
  );
}

export function SceneFilterFooter(props: {
  total: number;
  onClose: () => void;
}): unknown {
  const intl = useIntl();
  return (
    <div className="sidebar-footer">
      <Button className="sidebar-close-button" onClick={props.onClose}>
        {intl.formatMessage(
          { id: "actions.show_count_results" },
          { count: props.total }
        )}
      </Button>
    </div>
  );
}
