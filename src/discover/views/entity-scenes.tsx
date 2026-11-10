/**
 * The paged scene list the entity pages end with.
 *
 * The performer page and the studio page show the same thing — one entity's
 * works, filtered by search and sorted by date — so the list and its toolbar
 * live here once. The caller supplies the items and the released-only switch;
 * everything below is the local slice, and the shell (`ui/scene-list`) draws
 * the index, the pager and the dialog's page edges.
 */
import type { SceneStateFilter } from "@/config/scene-state";
import { pageFromSearch, withPageParam } from "@/lib/url";
import { React } from "@/ui/react";
import { pageActions } from "../context";
import { dpPrefs, toNum } from "../state";
import { filterItems, sortItems } from "../ui/dom";
import { FilteredToolbar } from "@/ui/filtered-toolbar";
import { SceneGrid, SceneListView } from "@/ui/scene-list";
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

/** The page the address names, in the one `p` parameter the lists share. */
export function pageFromUrl(): number {
  try {
    return pageFromSearch(String(window.location.search || "")) ?? 1;
  } catch {
    return 1;
  }
}

export function writePageToUrl(page: number): void {
  try {
    // Page one leaves the parameter out, like every other list address.
    // `replace`, not `push`: the back button should leave the page, not step
    // through its pages (Stash's list filters do the same).
    window.history.replaceState(
      {},
      "",
      withPageParam(String(window.location.href), page)
    );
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

  // The scene dialog's page edges. The shared shell registers them; a
  // performer page can mount this list twice (one per tab), so `owns`
  // compares the card's item with this list's own — the dialog then turns the
  // page it belongs to.
  const gridRef = React.useRef<HTMLDivElement | null>(null);
  const itemsRef = React.useRef(props.items);
  itemsRef.current = props.items;

  const all = sortItems(
    filterItems(props.items, search),
    sortDirection === "asc" ? "date-asc" : "date-desc"
  );
  const totalPages = Math.max(1, Math.ceil(all.length / perPage));
  const current = Math.min(page, totalPages);
  const start = (current - 1) * perPage;
  const slice = all.slice(start, start + perPage);

  const turn = {
    canTurn: (next: number) => next >= 1 && next <= totalPages,
    turnTo: (next: number) => {
      setPage(next);
      writePageToUrl(next);
    },
    owns: (anchor: Element | null) => {
      const item = (anchor as { __sdrItem?: unknown } | null)?.__sdrItem;
      return !!item && itemsRef.current.some((entry) => entry === item);
    },
  };

  const changePage = (next: number): void => {
    setPage(next);
    writePageToUrl(next);
  };

  return (
    <SceneListView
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
      page={current}
      perPage={perPage}
      total={all.length}
      onPage={changePage}
      gridRef={gridRef}
      turn={turn}
      registerPager={(pager) => pageActions().registerListPager?.(pager)}
    >
      <SceneGrid
        zoom={zoom}
        className="sdr-native-grid"
        gridRef={(element) => {
          gridRef.current = element;
        }}
      >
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
    </SceneListView>
  );
}
