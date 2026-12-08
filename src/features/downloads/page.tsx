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
import { boxNameForEndpoint } from "@/lib/box-name";
import { noteImage, prefetchImages } from "@/lib/image-cache";
import { t } from "@/lib/i18n";
import { LoadingIndicator } from "@/native/LoadingIndicator";
import { Pagination, PaginationIndex } from "@/native/Pagination";
import { React } from "@/ui/react";
import { usePluginSettings } from "@/ui/use-plugin-settings";
import {
  readDownloadParams,
  writeDownloadParams,
  type DownloadParams,
} from "./address";
import { DeleteDialog, FilesDialog, MoreDialog } from "./dialogs";
import { Row } from "./row";
import { DownloadsToolbar, type DownloadSourceOption } from "./toolbar";

const POLL_MS = 2500;

export function DownloadsView(): unknown {
  const [data, setData] = React.useState<DownloadPage | null>(null);
  const [deleting, setDeleting] = React.useState<DownloadRow | null>(null);
  const [more, setMore] = React.useState<DownloadRow | null>(null);
  const [picking, setPicking] = React.useState<{
    row: DownloadRow;
    files: DownloadFile[];
  } | null>(null);
  const [params, setParams] = React.useState<DownloadParams>(() =>
    readDownloadParams(window.location.search)
  );
  const settings = usePluginSettings();
  const [boxes, setBoxes] = React.useState<SourceBox[]>([]);
  const request = React.useRef(0);

  const load = React.useCallback((): void => {
    const id = request.current + 1;
    request.current = id;
    downloadsPage({
      q: params.q,
      source: params.source,
      downloader: params.downloader,
      statuses: params.statuses,
      sort: params.sort,
      dir: params.dir,
      page: params.page,
      per: params.per,
    })
      .then((next) => {
        // A slow answer for an older query must not overwrite a newer one.
        if (id !== request.current) return;
        setData(next);
        for (const row of next.rows) noteImage(row.cover, row.cover_local);
        prefetchImages(next.rows.map((row) => row.cover));
      })
      .catch(() => {
        if (id === request.current) {
          setData({ rows: [], total: 0, downloaders: [] });
        }
      });
  }, [params]);

  React.useEffect(() => {
    load();
    // A hidden tab has no reader to show the ledger to; the browser would
    // throttle the beat anyway. Skipping it keeps the checks honest, and
    // coming back refreshes once immediately instead of waiting a tick.
    const timer = window.setInterval(() => {
      if (!document.hidden) load();
    }, POLL_MS);
    const onVisible = (): void => {
      if (!document.hidden) load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  React.useEffect(() => {
    let live = true;
    getStashBoxes()
      .then((next) => {
        if (live) setBoxes(next as SourceBox[]);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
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
  const filtered =
    Boolean(params.q) ||
    Boolean(params.source) ||
    Boolean(params.downloader) ||
    params.statuses.length > 0;

  // Clamp once the backend has answered; before that the page is unknown.
  React.useEffect(() => {
    if (data === null) return;
    if (params.page > totalPages) update({ page: totalPages });
  }, [data, params.page, totalPages, update]);

  return (
    <div>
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
          {total === 0 ? (
            filtered ? null : (
              <div className="sdl-dl-empty">{t("sdl.downloads.empty")}</div>
            )
          ) : (
            <div>
              {rows.map((row) => (
                <Row
                  key={row.scene_key}
                  row={row}
                  onChanged={load}
                  onDelete={setDeleting}
                  onMore={setMore}
                  onFiles={(next, files) => setPicking({ row: next, files })}
                />
              ))}
            </div>
          )}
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
            load();
          }}
        />
      ) : null}
      {more ? (
        <MoreDialog
          row={more}
          onClose={() => setMore(null)}
          onDone={() => {
            setMore(null);
            load();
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
            load();
          }}
        />
      ) : null}
    </div>
  );
}
