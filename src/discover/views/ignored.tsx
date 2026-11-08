/**
 * The ignored scenes manager.
 *
 * A decision is one row on one source (v20), so this view is a plain list of
 * the scenes the reader hid, with a restore button each. It reads the rows
 * from the catalog (`only_ignored`), not from a snapshot: the store has no
 * snapshot to keep, and a row that is no longer listed on the source simply
 * does not appear.
 */
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import { catalogScenes } from "@/api/catalog";
import type { CatalogListRow } from "@/data/catalog-rows";
import { clear } from "@/stores/decisions";
import { pageActions } from "../context";
import { dpPrefs, pageState as state, toNum } from "../state";
import { Pager, PagerIndex } from "../ui/pager";
import { StateBox } from "../ui/status";
import { brandName } from "../bridge";

const PER_PAGE_SIZES = [24, 48, 96];

export function IgnoredView(): unknown {
  const [rows, setRows] = React.useState<CatalogListRow[] | null>(null);
  const [typed, setTyped] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const debounce = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined
  );

  const load = React.useCallback(() => {
    catalogScenes({ includeIgnored: true, onlyIgnored: true, limit: 0 })
      .then((result) => setRows(result?.scenes ?? []))
      .catch(() => setRows([]));
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  const perPage = toNum(dpPrefs().perPage, 24);
  const sizes = PER_PAGE_SIZES.includes(perPage)
    ? PER_PAGE_SIZES
    : [perPage, ...PER_PAGE_SIZES];

  const filtered = React.useMemo(() => {
    if (!rows) return [];
    const needle = query.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((row) =>
      [row.title, row.code, row.studio?.name, row.release_date]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(needle)
    );
  }, [rows, query]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
  if (state.page > totalPages) state.page = 1;
  const slice = filtered.slice(
    (state.page - 1) * perPage,
    state.page * perPage
  );

  async function restore(row: CatalogListRow): Promise<void> {
    setBusy(row.key);
    try {
      await clear("ignored", row.endpoint, row.id);
      load();
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <div className="sdr-dp-ignhead">
        <label className="sdr-dp-ignsearch">
          <input
            type="search"
            value={typed}
            placeholder={t("dp.ignored.search")}
            aria-label={t("dp.ignored.searchAria")}
            onChange={(event: Event) => {
              const value = (event.target as HTMLInputElement).value;
              setTyped(value);
              clearTimeout(debounce.current);
              debounce.current = setTimeout(() => {
                setQuery(value);
                state.page = 1;
                pageActions().render();
              }, 150);
            }}
          />
        </label>
        <div className="sdr-dp-igntabs">
          {rows ? (
            <span className="badge bg-secondary">
              {t("dp.ignored.count", { count: rows.length })}
            </span>
          ) : null}
        </div>
      </div>

      {rows === null ? (
        <StateBox kind="loading" />
      ) : !filtered.length ? (
        <StateBox
          kind="empty"
          message={query ? t("dp.ignored.noMatch") : t("dp.ignored.empty")}
        />
      ) : (
        <div className="sdr-dp-ignlist">
          {slice.map((row) => (
            <div className="sdr-dp-ignrow" key={row.key}>
              <div className="sdr-dp-ignrow-main">
                <div className="sdr-dp-ignrow-title">
                  {row.title || row.code || row.id}
                </div>
                <div className="sdr-dp-ignrow-meta">
                  {[
                    row.code,
                    row.release_date,
                    row.studio?.name,
                    brandName(row.endpoint),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm"
                disabled={busy === row.key}
                onClick={() => void restore(row)}
              >
                {t("dp.ignored.restore")}
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="sdr-dp-ignpager">
        <PagerIndex total={filtered.length} perPage={perPage} />
        <Pager total={filtered.length} perPage={perPage} />
        <select
          className="form-select form-select-sm"
          value={perPage}
          onChange={(event: Event) => {
            const value = Number((event.target as HTMLSelectElement).value);
            dpPrefs().perPage = value;
            state.page = 1;
            pageActions().render();
          }}
        >
          {sizes.map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}
