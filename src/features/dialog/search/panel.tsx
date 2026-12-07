/**
 * The scene dialog's indexer search: the bar, the result list and its
 * paging.
 *
 * The panel owns everything a search produces — the results, the page and the
 * error — because a dialog rebuild is meant to drop them. The action row's
 * "Search Resources" button only leaves a request in `search/state`, which is
 * also where the "a search is running" flag comes from.
 */
import { t } from "@/lib/i18n";
import { Pagination } from "@/native/Pagination";
import { Table } from "@/native/stash";
import { LoadingIndicator } from "@/native/LoadingIndicator";
import { React } from "@/ui/react";
import { usePluginSettings } from "@/ui/use-plugin-settings";
import {
  downloadProfiles,
  resolveDownloadProfile,
} from "@/config/download-profiles";
import {
  type SortDirection,
  type SortKey,
  filterResults,
  sortResults,
} from "./advanced/model";
import { SearchAdvancedPanel } from "./advanced/panel";
import { readDefaultKind, saveDefaultKind } from "./advanced/storage";
import { SearchBar } from "./bar";
import { type SearchKind } from "./query";
import { ResultRow } from "./results";
import { currentSearchScene, useDialogSearch } from "./state";
import { useDownloadLock } from "./use-download-lock";
import { useProviders } from "./advanced/use-providers";
import { useSearchCatalog } from "./advanced/use-catalog";
import { useSearchRun } from "./use-search-run";
import { useSearchOptions } from "./advanced/use-options";

export function SearchPanel(): unknown {
  const store = useDialogSearch();
  const scene = currentSearchScene(store.target);
  const settings = usePluginSettings();
  const endpoint = scene?.endpoint ?? "";
  // The pin writes the source's default and this state follows it at once;
  // the settings write is the durable copy, retried like the advanced options.
  const [pickedDefault, setPickedDefault] = React.useState<{
    endpoint: string;
    kind: SearchKind;
  } | null>(null);
  const defaultKind = React.useMemo(
    () =>
      pickedDefault && pickedDefault.endpoint === endpoint
        ? pickedDefault.kind
        : readDefaultKind(settings, endpoint),
    [pickedDefault, settings, endpoint]
  );
  const pickDefaultKind = (kind: SearchKind): void => {
    if (kind === defaultKind) return;
    setPickedDefault({ endpoint, kind });
    void saveDefaultKind(endpoint, kind);
  };
  // One policy set for the whole table: every result row would otherwise
  // subscribe to the settings and rebuild the same list. The set follows the
  // downloader this session is on, which may differ from the settings' one.
  const { provider, downloader, enabled, downloaderOn, providers } =
    useProviders();
  const profiles = React.useMemo(
    () => downloadProfiles(settings, downloader),
    [settings, downloader]
  );
  const initialProfileId = React.useMemo(
    () =>
      resolveDownloadProfile(settings, endpoint, undefined, downloader).profile
        ?.id ?? "",
    [settings, endpoint, downloader]
  );
  const { advanced, hiddenColumns, updateAdvanced, updateHiddenColumns } =
    useSearchOptions(scene?.endpoint ?? "", provider);
  const {
    input,
    setInput,
    candidates,
    results,
    page,
    setPage,
    searching,
    inputRef,
    barRef,
    runSearch,
  } = useSearchRun(advanced, provider, defaultKind);
  const showBar = Boolean(store.request);
  const { indexerOptions, categoryOptions, indexersLoading, capsLoading } =
    useSearchCatalog({
      showBar,
      indexerEnabled: enabled.indexer,
      provider,
      advanced,
      results,
      updateAdvanced,
    });
  const { download, reload } = useDownloadLock(scene);
  const [advancedOpen, setAdvancedOpen] = React.useState(false);

  // A persisted sort on a column that is now hidden has no header to show it.
  React.useEffect(() => {
    if (advanced.sortKey && hiddenColumns.includes(advanced.sortKey)) {
      updateAdvanced({ ...advanced, sortKey: "" });
    }
  }, [hiddenColumns, advanced.sortKey]);

  const visible = React.useMemo(
    () =>
      results
        ? sortResults(filterResults(results.items, advanced), advanced)
        : [],
    [results, advanced]
  );

  // A filter, a sort or a page-size change can leave the page out of range.
  React.useEffect(() => {
    setPage(1);
  }, [advanced]);

  // Title reads naturally A→Z; everything else is most useful biggest-first.
  const firstDirection = (key: SortKey): SortDirection =>
    key === "title" ? "asc" : "desc";

  // Three presses: sort, reverse, back to the indexer's own order.
  const pressSort = (key: SortKey) => {
    if (advanced.sortKey !== key) {
      updateAdvanced({
        ...advanced,
        sortKey: key,
        sortDirection: firstDirection(key),
      });
      return;
    }
    if (advanced.sortDirection === firstDirection(key)) {
      updateAdvanced({
        ...advanced,
        sortKey: key,
        sortDirection: firstDirection(key) === "asc" ? "desc" : "asc",
      });
      return;
    }
    updateAdvanced({ ...advanced, sortKey: "", sortDirection: "desc" });
  };

  const sortButton = (label: string, key: SortKey) => {
    const active = advanced.sortKey === key;
    const arrow = active
      ? advanced.sortDirection === "asc"
        ? " ▲"
        : " ▼"
      : "";
    return (
      <button
        type="button"
        className="sdl-sort-btn"
        onClick={() => pressSort(key)}
      >
        {label}
        {arrow}
      </button>
    );
  };

  const totalPages = results
    ? Math.max(1, Math.ceil(visible.length / advanced.pageSize))
    : 1;
  const start = (page - 1) * advanced.pageSize;
  const pageItems = visible.slice(start, start + advanced.pageSize);

  return (
    <div className="sdl-search-panel">
      {showBar ? (
        enabled.indexer ? (
          <>
            <SearchBar
              barRef={barRef}
              inputRef={inputRef}
              value={input}
              candidates={candidates}
              defaultKind={defaultKind}
              advancedOpen={advancedOpen}
              onChange={setInput}
              onPick={(candidate) => runSearch(candidate.q)}
              onSubmit={() => runSearch(input)}
              onToggleAdvanced={() => setAdvancedOpen((open) => !open)}
              onSetDefaultKind={pickDefaultKind}
            />
            {advancedOpen ? (
              <SearchAdvancedPanel
                value={advanced}
                indexers={indexerOptions}
                categories={categoryOptions}
                categoriesLoading={capsLoading}
                indexersLoading={indexersLoading}
                hiddenColumns={hiddenColumns}
                onHiddenColumnsChange={updateHiddenColumns}
                onChange={updateAdvanced}
                providers={providers}
              />
            ) : null}
          </>
        ) : (
          <div className="sdl-search-off">
            {t("sdl.dialog.search.indexerOff")}
          </div>
        )
      ) : null}

      {searching ? <LoadingIndicator /> : null}

      {results && !searching ? (
        <>
          <h6 className="sdl-search-header">
            {visible.length !== results.items.length
              ? t("sdl.dialog.search.results.header.filtered", {
                  shown: visible.length,
                  total: results.items.length,
                })
              : t("sdl.dialog.search.results.header.title", {
                  count: visible.length,
                })}
          </h6>

          {results.truncated ? (
            <div className="sdl-search-truncated text-muted">
              {t("sdl.dialog.search.results.header.truncated", {
                count: results.count,
                shown: results.shown,
              })}
            </div>
          ) : null}

          {pageItems.length ? (
            <div className="sdl-search-list">
              <Table striped className="sdl-search-table">
                <thead>
                  <tr>
                    {hiddenColumns.includes("badge") ? null : (
                      <th className="sdl-search-badge-cell" />
                    )}
                    <th className="sdl-search-col-title">
                      {sortButton(
                        t("sdl.dialog.search.results.column.title"),
                        "title"
                      )}
                    </th>
                    {hiddenColumns.includes("indexer") ? null : (
                      <th>{t("sdl.general.indexer")}</th>
                    )}
                    {hiddenColumns.includes("age") ? null : (
                      <th className="text-end">
                        {sortButton(
                          t("sdl.dialog.search.results.column.age"),
                          "age"
                        )}
                      </th>
                    )}
                    {hiddenColumns.includes("size") ? null : (
                      <th className="text-end">
                        {sortButton(
                          t("sdl.dialog.search.results.column.size"),
                          "size"
                        )}
                      </th>
                    )}
                    {hiddenColumns.includes("seeders") ? null : (
                      <th className="text-end">
                        {sortButton(
                          t("sdl.dialog.search.results.column.seeders"),
                          "seeders"
                        )}
                      </th>
                    )}
                    {hiddenColumns.includes("leechers") ? null : (
                      <th className="text-end">
                        {sortButton(
                          t("sdl.dialog.search.results.column.leechers"),
                          "leechers"
                        )}
                      </th>
                    )}
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((res, index) => (
                    <ResultRow
                      // A torrent's identity, not its place in the visible
                      // list: a filter or a new search must not carry a row's
                      // local state (copied, push failure) onto another one.
                      key={
                        res.infohash ||
                        res.link ||
                        res.magnet ||
                        `${res.title ?? ""}:${start + index}`
                      }
                      res={res}
                      hiddenColumns={hiddenColumns}
                      downloaderOn={downloaderOn}
                      downloader={downloader}
                      profiles={profiles}
                      initialProfileId={initialProfileId}
                      scene={scene}
                      download={download}
                      onPushed={reload}
                    />
                  ))}
                </tbody>
              </Table>
            </div>
          ) : null}

          {totalPages > 1 ? (
            <div className="sdl-search-pager">
              <Pagination
                itemsPerPage={advanced.pageSize}
                currentPage={page}
                // The pager counts what the table draws: `onlyFree`/
                // `onlyAlive` can take rows out, and offering a page past
                // them turns the body empty with the header and pager left.
                totalItems={visible.length}
                onChangePage={setPage}
                pagePopupPlacement="top"
              />
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
