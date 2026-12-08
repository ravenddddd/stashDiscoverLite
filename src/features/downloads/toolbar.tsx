/**
 * The downloads toolbar: search, sort, page size, source and status.
 *
 * The controls are Stash's own (ClearableInput, SortBySelect,
 * PageSizeSelector); the two filters are native Dropdowns. The shared
 * scene-list toolbar is not used because it forces a zoom slider and the
 * scene-specific props, which have no meaning on this page.
 */
import { ClearableInput } from "@/native/ClearableInput";
import { PageSizeSelector } from "@/native/PageSizeSelector";
import { SortBySelect } from "@/native/SortBySelect";
import {
  ButtonToolbar,
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
  faFilter,
  FormCheck,
  Icon,
} from "@/native/stash";
import { React } from "@/ui/react";
import { t } from "@/lib/i18n";
import {
  defaultDirFor,
  orderedGroups,
  type DownloadParams,
  type DownloadSort,
} from "./address";
import {
  DOWNLOAD_GROUPS,
  groupLabel,
  type DownloadGroup,
} from "./status-groups";

const SEARCH_DEBOUNCE_MS = 250;

export interface DownloadSourceOption {
  endpoint: string;
  name: string;
}

export function DownloadsToolbar(props: {
  params: DownloadParams;
  counts: Record<DownloadGroup, number>;
  sources: readonly DownloadSourceOption[];
  onChange(patch: Partial<DownloadParams>, resetPage?: boolean): void;
}): unknown {
  const { params, onChange } = props;
  const [draft, setDraft] = React.useState(params.q);
  const id = React.useId();

  // The input keeps its own draft; the committed term (and the address) move
  // only after a pause, the same way the scene toolbar's search does it.
  React.useEffect(() => {
    setDraft(params.q);
  }, [params.q]);
  React.useEffect(() => {
    if (draft === params.q) return;
    const timer = window.setTimeout(
      () => onChange({ q: draft }, true),
      SEARCH_DEBOUNCE_MS
    );
    return () => window.clearTimeout(timer);
  }, [draft, params.q, onChange]);

  const selected = new Set(params.statuses);
  const total = Object.values(props.counts).reduce((sum, n) => sum + n, 0);
  const sourceName =
    props.sources.find((entry) => entry.endpoint === params.source)?.name ?? "";
  const sortOptions = [
    { value: "date", messageID: "", label: t("dp.dl.toolbar.sortDate") },
    { value: "title", messageID: "", label: t("dp.dl.toolbar.sortTitle") },
    { value: "status", messageID: "", label: t("dp.dl.toolbar.sortStatus") },
  ];

  const toggleGroup = (group: DownloadGroup): void => {
    const next = new Set(selected);
    if (next.has(group)) next.delete(group);
    else next.add(group);
    onChange({ statuses: orderedGroups([...next]) }, true);
  };

  return (
    <ButtonToolbar className="sdl-dl-toolbar">
      <ClearableInput
        className="search-term-input sdl-dl-search"
        value={draft}
        setValue={setDraft}
        placeholder={t("dp.dl.toolbar.search")}
      />
      <SortBySelect
        sortBy={params.sort}
        sortDirection={params.dir}
        options={sortOptions}
        onChangeSortBy={(value: string | null) => {
          const sort = (value || "date") as DownloadSort;
          onChange({ sort, dir: defaultDirFor(sort) }, true);
        }}
        onChangeSortDirection={() =>
          onChange({ dir: params.dir === "asc" ? "desc" : "asc" }, true)
        }
      />
      <PageSizeSelector
        pageSize={params.per}
        setPageSize={(size) => onChange({ per: size }, true)}
      />
      <Dropdown>
        <DropdownToggle variant="secondary">
          {sourceName || t("dp.dl.toolbar.sourceAll")}
        </DropdownToggle>
        <DropdownMenu>
          <DropdownItem
            active={!params.source}
            onClick={() => onChange({ source: "" }, true)}
          >
            {t("dp.dl.toolbar.sourceAll")}
          </DropdownItem>
          {props.sources.map((entry) => (
            <DropdownItem
              key={entry.endpoint}
              active={entry.endpoint === params.source}
              onClick={() => onChange({ source: entry.endpoint }, true)}
            >
              {entry.name}
            </DropdownItem>
          ))}
        </DropdownMenu>
      </Dropdown>
      <Dropdown autoClose="outside">
        <DropdownToggle variant="primary">
          <Icon icon={faFilter} />
          {params.statuses.length
            ? t("dp.dl.toolbar.statusSelected", { n: params.statuses.length })
            : t("dp.dl.toolbar.statusAll")}
        </DropdownToggle>
        <DropdownMenu className="sdl-dl-status-menu">
          <FormCheck
            id={`${id}-all`}
            type="checkbox"
            checked={params.statuses.length === 0}
            onChange={() => onChange({ statuses: [] }, true)}
            label={
              <span className="sdl-dl-filter-option">
                {t("dp.dl.toolbar.statusAll")}
                <span className="sdl-dl-filter-count">{total}</span>
              </span>
            }
          />
          {DOWNLOAD_GROUPS.map((group) => (
            <FormCheck
              key={group}
              id={`${id}-${group}`}
              type="checkbox"
              checked={selected.has(group)}
              onChange={() => toggleGroup(group)}
              label={
                <span className="sdl-dl-filter-option">
                  {groupLabel(group)}
                  <span className="sdl-dl-filter-count">
                    {props.counts[group]}
                  </span>
                </span>
              }
            />
          ))}
        </DropdownMenu>
      </Dropdown>
    </ButtonToolbar>
  );
}
