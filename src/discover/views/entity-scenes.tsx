/**
 * The paged scene list the entity pages end with.
 *
 * The performer page and the studio page show the same thing — one entity's
 * works, filtered by search and sorted by date — so the list, its toolbar and
 * its pager live here once. The caller supplies the items and the
 * released-only switch; everything below is presentation.
 */
import type { SceneStateFilter } from "@/config/scene-state";
import { React } from "@/ui/react";
import { dpPrefs, toNum } from "../state";
import { filterItems, sortItems } from "../ui/dom";
import { Pagination, PaginationIndex } from "@/native/Pagination";
import { FilteredToolbar } from "@/ui/filtered-toolbar";
import { SceneGrid, SceneList } from "@/ui/scene-list";
import { layoutCardGrid } from "@/ui/card-grid";
import { DiscoverSceneCard, type SceneItem } from "../render/scene-cards";

export interface SceneItemLike {
  endpoint: string;
  scene: {
    id: string | number;
    release_date?: string | null;
    title?: string | null;
    code?: string | null;
    details?: string | null;
    studio?: { name?: string | null } | null;
    performers?: Array<{
      performer?: { name?: string | null } | null;
    } | null> | null;
    tags?: Array<{ name?: string | null } | null> | null;
  };
  [key: string]: unknown;
}

/** Page number in the address, the way Stash's list filters keep it. */
function pageFromUrl(): number {
  try {
    const value = Number(
      new URLSearchParams(window.location.search).get("page")
    );
    return Number.isFinite(value) && value > 1 ? Math.floor(value) : 1;
  } catch {
    return 1;
  }
}

function writePageToUrl(page: number): void {
  try {
    const url = new URL(window.location.href);
    if (page > 1) url.searchParams.set("page", String(page));
    else url.searchParams.delete("page");
    // `replace`, not `push`: the back button should leave the page, not step
    // through its pages (Stash's list filters do the same).
    window.history.replaceState({}, "", url.toString());
  } catch {
    /* a blocked history write only loses the address */
  }
}

/** The paginated scene list both entity pages end with. */
export function FilterScenes(props: {
  items: SceneItemLike[];
  releasedOnly: boolean;
  onReleasedOnly(releasedOnly: boolean): void;
  sceneState: SceneStateFilter;
  onSceneState(next: SceneStateFilter): void;
  /** A page-specific control, beside the shared ones. */
  extra?: unknown;
  /** The entity's source switch, drawn after the page size. */
  sourceSwitch?: unknown;
}): unknown {
  const [search, setSearch] = React.useState("");
  const [sortDirection, setSortDirection] = React.useState<"asc" | "desc">(
    "desc"
  );
  const [perPage, setPerPage] = React.useState(() =>
    toNum(dpPrefs().perPage, 40)
  );
  const [zoom, setZoom] = React.useState(1);
  const [page, setPage] = React.useState(pageFromUrl);

  const all = sortItems(
    filterItems(props.items, search),
    sortDirection === "asc" ? "date-asc" : "date-desc"
  );
  const totalPages = Math.max(1, Math.ceil(all.length / perPage));
  const current = Math.min(page, totalPages);
  const start = (current - 1) * perPage;
  const slice = all.slice(start, start + perPage);

  // The native card width is written by the same pass the injected tab uses
  // (`layoutCardGrid`); run it when the slice or the zoom changes, and after a
  // resize.
  React.useLayoutEffect(() => {
    layoutCardGrid();
  }, [slice, zoom]);
  React.useEffect(() => {
    const relayout = () => layoutCardGrid();
    window.addEventListener("resize", relayout);
    return () => window.removeEventListener("resize", relayout);
  }, []);

  const changePage = (next: number): void => {
    setPage(next);
    writePageToUrl(next);
  };

  return (
    <SceneList
      toolbar={
        <FilteredToolbar
          search={search}
          onSearch={(value) => {
            setSearch(value);
            setPage(1);
          }}
          sortDirection={sortDirection}
          onSortDirection={setSortDirection}
          perPage={perPage}
          onPerPage={(size) => {
            setPerPage(size);
            setPage(1);
          }}
          zoom={zoom}
          onZoom={setZoom}
          releasedOnly={props.releasedOnly}
          onReleasedOnly={props.onReleasedOnly}
          sceneState={props.sceneState}
          onSceneState={props.onSceneState}
          extra={props.extra}
          sourceSwitch={props.sourceSwitch}
        />
      }
      index={
        <PaginationIndex
          itemsPerPage={perPage}
          currentPage={current}
          totalItems={all.length}
        />
      }
      pager={
        all.length > perPage ? (
          <div className="sdr-pager">
            <Pagination
              itemsPerPage={perPage}
              currentPage={current}
              totalItems={all.length}
              onChangePage={changePage}
              pagePopupPlacement="top"
            />
          </div>
        ) : null
      }
    >
      <SceneGrid zoom={zoom} className="sdr-native-grid">
        {slice.map((item, index) => (
          <DiscoverSceneCard
            key={`${String((item as { endpoint?: string }).endpoint)}:${String(
              (item as { scene?: { id?: string | number } }).scene?.id ?? index
            )}`}
            item={item as unknown as SceneItem}
            options={{}}
          />
        ))}
      </SceneGrid>
    </SceneList>
  );
}
