/**
 * The downloads view: every scene the reader pushed to a downloader.
 *
 * The rows are the plugin's own ledger (`api/downloads`); the resident
 * heartbeat is what asks the downloaders, so this page never does. It re-reads
 * the local rows every few seconds while it is on screen — a cheap read — and
 * a push, a completion or a failed torrent shows up on its own.
 *
 * The page owns the address, the toolbar and the paging. One row is `Row` in
 * `./row.tsx`; the three dialogs are in `./dialogs.tsx`; how a row is worded
 * is `./format.ts`.
 */
import {
  downloadsPage,
  type DownloadFile,
  type DownloadPage,
  type DownloadRow,
} from "@/api/downloads";
import { orderedSources, type SourceBox } from "@/config/source-order";
import { getStashBoxes } from "@/data/source-rows";
import {
  type DialogItem,
  subscribeDialogItem,
} from "@/features/dialog/controller";
import { itemKey } from "@/features/dialog/nav";
import { boxNameForEndpoint } from "@/lib/box-name";
import { noteImage, prefetchImages } from "@/lib/image-cache";
import { imageRef } from "@/data/image-ref";
import { LoadingIndicator } from "@/native/components/Shared/LoadingIndicator";
import {
  Pagination,
  PaginationIndex,
} from "@/native/components/List/Pagination";
import { flushSyncWork, React } from "@/ui/react";
import { registerListPager } from "@/ui/scene-list/pager";
import { useMountedRef } from "@/ui/hooks/use-mounted-ref";
import { usePluginSettings } from "@/ui/hooks/use-plugin-settings";
import {
  readDownloadParams,
  writeDownloadParams,
  type DownloadParams,
} from "@/data/downloads-address";
import { DeleteDialog, FilesDialog, StepsDialog } from "./dialogs";
import { downloadDialogItem, syncDownloadDialogItem } from "./dialog-item";
import { keyParts } from "./format";
import { Row } from "./row";
import { DownloadsToolbar, type DownloadSourceOption } from "./toolbar";

const POLL_MS = 2500;

export function DownloadsView(): unknown {
  const [data, setData] = React.useState<DownloadPage | null>(null);
  const [deleting, setDeleting] = React.useState<DownloadRow | null>(null);
  const [steps, setSteps] = React.useState<DownloadRow | null>(null);
  const [picking, setPicking] = React.useState<{
    row: DownloadRow;
    files: DownloadFile[];
  } | null>(null);
  const [params, setParams] = React.useState<DownloadParams>(() =>
    readDownloadParams(window.location.search)
  );
  const [activeKey, setActiveKey] = React.useState("");
  const settings = usePluginSettings();
  const [boxes, setBoxes] = React.useState<SourceBox[]>([]);
  const request = React.useRef(0);
  const pageRef = React.useRef(1);
  const totalPagesRef = React.useRef(1);
  const itemsRef = React.useRef<DialogItem[]>([]);
  const itemCache = React.useRef(new Map<string, DialogItem>());
  const turnWaiters = React.useRef<
    Array<{ page: number; resolve(ok: boolean): void }>
  >([]);
  const rootRef = React.useRef<HTMLDivElement | null>(null);

  /**
   * Reads one page query and paints it. A page turn waits for this same read,
   * so its rows reach the DOM before the dialog opens the neighbouring card.
   */
  const loadPage = React.useCallback((query: DownloadParams): void => {
    const id = request.current + 1;
    request.current = id;
    const turning = (): boolean =>
      turnWaiters.current.some((entry) => entry.page === query.page);
    const apply = (next: DownloadPage): void => {
      if (turning()) flushSyncWork(() => setData(next));
      else setData(next);
    };
    const settle = (ok: boolean): void => {
      const matched: typeof turnWaiters.current = [];
      const waiting: typeof turnWaiters.current = [];
      for (const entry of turnWaiters.current) {
        (entry.page === query.page ? matched : waiting).push(entry);
      }
      turnWaiters.current = waiting;
      for (const entry of matched) entry.resolve(ok);
    };
    void downloadsPage({
      q: query.q,
      source: query.source,
      downloader: query.downloader,
      statuses: query.statuses,
      sort: query.sort,
      dir: query.dir,
      page: query.page,
      per: query.per,
    })
      .then((next) => {
        // A slow answer for an older query must not overwrite a newer one.
        if (id !== request.current) return;
        for (const row of next.rows) noteImage(row.cover, row.cover_local);
        apply(next);
        prefetchImages(
          next.rows.map((row) => {
            const { endpoint, sceneId } = keyParts(row.scene_key);
            return imageRef("cover", endpoint, sceneId, row.cover);
          })
        );
        settle(true);
      })
      .catch(() => {
        if (id !== request.current) return;
        apply({ rows: [], total: 0, downloaders: [] });
        settle(false);
      });
  }, []);

  const reload = React.useCallback((): void => {
    loadPage(params);
  }, [loadPage, params]);

  React.useEffect(() => {
    loadPage(params);
    // A hidden tab has no reader to show the ledger to; the browser would
    // throttle the beat anyway. Skipping it keeps the checks honest, and
    // coming back refreshes once immediately instead of waiting a tick.
    const timer = window.setInterval(() => {
      if (!document.hidden) loadPage(params);
    }, POLL_MS);
    const onVisible = (): void => {
      if (!document.hidden) loadPage(params);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [loadPage, params]);

  const mounted = useMountedRef();
  React.useEffect(() => {
    getStashBoxes()
      .then((next) => {
        if (mounted.current) setBoxes(next as SourceBox[]);
      })
      .catch(() => undefined);
  }, []);

  const update = React.useCallback(
    (patch: Partial<DownloadParams>, resetPage = false): void => {
      setParams((prev) => {
        const next: DownloadParams = {
          ...prev,
          ...patch,
          ...(resetPage ? { page: 1 } : {}),
        };
        writeDownloadParams(next);
        return next;
      });
    },
    []
  );

  const canTurnPage = React.useCallback((delta: 1 | -1): boolean => {
    const next = pageRef.current + delta;
    return next >= 1 && next <= totalPagesRef.current;
  }, []);

  /**
   * Turns the list's page for the scene dialog: asks for the neighbouring
   * page, waits until its rows are painted, and hands back the card that
   * continues the walk (the first on the next page, the last on the previous).
   */
  const turnPage = React.useCallback(
    async (delta: 1 | -1): Promise<DialogItem | null> => {
      if (!canTurnPage(delta)) return null;
      const previous = pageRef.current;
      const next = previous + delta;
      const settled = new Promise<boolean>((resolve) => {
        turnWaiters.current.push({ page: next, resolve });
      });
      update({ page: next });
      const ok = await settled;
      if (!ok) {
        if (pageRef.current === next) update({ page: previous });
        return null;
      }
      const list = itemsRef.current;
      if (!list.length) return null;
      return delta > 0 ? (list[0] ?? null) : (list[list.length - 1] ?? null);
    },
    [canTurnPage, update]
  );

  const sources = React.useMemo<DownloadSourceOption[]>(
    () =>
      orderedSources(settings, boxes)
        .filter((entry) => entry.enabled)
        .map((entry) => ({
          endpoint: entry.endpoint,
          name: boxNameForEndpoint(entry.endpoint),
        })),
    [settings, boxes]
  );

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / params.per));
  const page = Math.min(params.page, totalPages);

  pageRef.current = page;
  totalPagesRef.current = totalPages;

  // One item per openable row, reused across polls so the dialog's walk keeps
  // matching its open card by identity while the ledger refreshes.
  const items = React.useMemo(() => {
    const previous = itemCache.current;
    const next = new Map<string, DialogItem>();
    for (const row of rows) {
      let item = previous.get(row.scene_key);
      if (item) {
        syncDownloadDialogItem(item, row);
      } else {
        const created = downloadDialogItem(row);
        if (!created) continue;
        item = created;
      }
      next.set(row.scene_key, item);
    }
    itemCache.current = next;
    return next;
  }, [rows]);
  itemsRef.current = [...items.values()];

  // The dialog is the only owner of which scene is on screen; the page only
  // follows it, highlighting the matching row and scrolling it into reach.
  React.useEffect(
    () =>
      subscribeDialogItem((item) => setActiveKey(item ? itemKey(item) : "")),
    []
  );

  React.useEffect(() => {
    if (!activeKey) return;
    const root = rootRef.current;
    if (!root) return;
    for (const node of root.querySelectorAll<HTMLElement>(".sdl-dl-row")) {
      if (node.dataset.sceneKey !== activeKey) continue;
      node.scrollIntoView?.({ block: "nearest" });
      return;
    }
  }, [activeKey]);

  // The current page as the scene dialog's page edges see it.
  React.useEffect(
    () =>
      registerListPager({
        items: () => itemsRef.current,
        canTurn: canTurnPage,
        turn: (delta) => turnPage(delta),
      }),
    [canTurnPage, turnPage]
  );

  // Clamp once the backend has answered; before that the page is unknown.
  React.useEffect(() => {
    if (data === null) return;
    if (params.page > totalPages) update({ page: totalPages });
  }, [data, params.page, totalPages, update]);

  return (
    <div ref={rootRef}>
      <DownloadsToolbar
        params={params}
        sources={sources}
        downloaders={data?.downloaders ?? []}
        onChange={update}
      />
      {data === null ? (
        <LoadingIndicator />
      ) : (
        <>
          <div className="sdl-dl-index">
            <PaginationIndex
              itemsPerPage={params.per}
              currentPage={page}
              totalItems={total}
              rowCount={rows.length}
            />
          </div>
          {rows.map((row) => (
            <Row
              key={row.scene_key}
              row={row}
              item={items.get(row.scene_key) ?? null}
              active={activeKey === row.scene_key}
              onChanged={reload}
              onDelete={setDeleting}
              onSteps={setSteps}
              onFiles={(next, files) => setPicking({ row: next, files })}
            />
          ))}
          <div className="sdl-dl-pager">
            <Pagination
              itemsPerPage={params.per}
              currentPage={page}
              totalItems={total}
              onChangePage={(next) => update({ page: next })}
              pagePopupPlacement="top"
            />
          </div>
        </>
      )}
      {deleting ? (
        <DeleteDialog
          row={deleting}
          onClose={() => setDeleting(null)}
          onDone={() => {
            setDeleting(null);
            reload();
          }}
        />
      ) : null}
      {steps ? (
        <StepsDialog
          row={steps}
          onClose={() => setSteps(null)}
          onDone={() => {
            setSteps(null);
            reload();
          }}
        />
      ) : null}
      {picking ? (
        <FilesDialog
          row={picking.row}
          files={picking.files}
          onClose={() => setPicking(null)}
          onDone={() => {
            setPicking(null);
            reload();
          }}
        />
      ) : null}
    </div>
  );
}
