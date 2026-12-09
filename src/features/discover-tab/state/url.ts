/**
 * The tab's address while it is the pane on screen.
 *
 * The page, the source, the sort, the search and the criteria all ride in the
 * native page's query (`?tab=discover&p=3&endpoint=…&c=…`), so a reload or a
 * shared link opens the same list. This lives beside the state because both
 * the controller and the paging machine write the page number.
 */
import { withSearchParam } from "@/config/search";
import { DATE_DESC, withSortParams } from "@/config/sort";
import { withCriteriaParams } from "@/features/filter/host";
import {
  discoverPageUrl,
  discoverPathBase,
  replaceUrlSilently,
  withEndpointParam,
} from "@/features/discover-tab/route";
import { sessionState as _state } from "./session";

export function syncTabUrl(): void {
  // The tab only owns the address while it is the pane on screen. The count
  // read runs before it is opened (the badge), and rewriting the address then
  // would drag the reader off the native tab they are on.
  if (!_state.tabActive) return;
  const base = discoverPathBase(_state.entityType, _state.performerId);
  if (!base) return;
  const target = withCriteriaParams(
    withSearchParam(
      withSortParams(
        withEndpointParam(
          discoverPageUrl(base, _state.currentPage),
          _state.pageEndpoint
        ),
        {
          key: _state.sortKey,
          dir: _state.sortDir === "ASC" ? "asc" : "desc",
          seed: _state.sortSeed,
        },
        DATE_DESC
      ),
      _state.searchQuery
    ),
    _state.criteria
  );
  replaceUrlSilently(target);
}
