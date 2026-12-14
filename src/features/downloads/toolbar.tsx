/**
 * The downloads toolbar: search, sort, page size, source, downloader and
 * status.
 *
 * The controls are Stash's own (ClearableInput, SortBySelect,
 * PageSizeSelector); the filters are native Dropdowns. The shared
 * scene-list toolbar is not used because it forces a zoom slider and the
 * scene-specific props, which have no meaning on this page.
 */
import { ClearableInput } from "@/native/components/Shared/ClearableInput";
import { PageSizeSelector } from "@/native/components/List/PageSizeSelector";
import { SortBySelect } from "@/native/components/List/SortBySelect";
import {
  ButtonToolbar,
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
} from "@/native/stash";
import { React } from "@/ui/react";
import { t } from "@/lib/i18n";
import { boxNameForEndpoint } from "@/lib/box-name";
import { downloaderSpec } from "@/config/downloaders";
import {
  defaultDownloadDir,
  MAX_PAGE_SIZE,
  type DownloadParams,
  type DownloadSort,
} from "@/data/downloads-address";
import {
  DOWNLOAD_GROUPS,
  GROUP_VARIANTS,
  groupLabel,
} from "@/data/download-status-groups";

const SEARCH_DEBOUNCE_MS = 250;

export interface DownloadSourceOption {
  endpoint: string;
  name: string;
}

/** The provider's name as the row's chip shows it. */
function downloaderLabel(id: string): string {
  if (id === "whisparr") return "Whisparr";
  return downloaderSpec(id)?.name || id;
}

export function DownloadsToolbar(props: {
  params: DownloadParams;
  sources: readonly DownloadSourceOption[];
  downloaders: readonly string[];
  onChange(patch: Partial<DownloadParams>, resetPage?: boolean): void;
}): unknown {
  const { params, onChange } = props;
  const [draft, setDraft] = React.useState(params.q);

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

  const status = params.statuses[0] ?? "";
  // An address can name a source the settings no longer enable; the toggle
  // still names it rather than reading "all" while the list is filtered.
  const sourceName =
    props.sources.find((entry) => entry.endpoint === params.source)?.name ||
    (params.source ? boxNameForEndpoint(params.source) : "");
  // Date and title are Stash's own words; status is ours.
  const sortOptions = [
    { value: "date", messageID: "date" },
    { value: "title", messageID: "title" },
    {
      value: "status",
      messageID: "",
      label: t("sdl.downloads.toolbar.sortStatus"),
    },
  ];

  return (
    <ButtonToolbar className="sdl-dl-toolbar">
      <ClearableInput
        className="search-term-input sdl-dl-search"
        value={draft}
        setValue={setDraft}
        placeholder={t("sdl.downloads.toolbar.search", {
          title: t("native.title"),
          code: t("native.scene_code"),
        })}
      />
      <SortBySelect
        sortBy={params.sort}
        sortDirection={params.dir}
        options={sortOptions}
        onChangeSortBy={(value: string | null) => {
          const sort = (value || "date") as DownloadSort;
          onChange({ sort, dir: defaultDownloadDir(sort) }, true);
        }}
        onChangeSortDirection={() =>
          onChange({ dir: params.dir === "asc" ? "desc" : "asc" }, true)
        }
      />
      <PageSizeSelector
        pageSize={params.per}
        setPageSize={(size) =>
          onChange({ per: Math.min(size, MAX_PAGE_SIZE) }, true)
        }
      />
      <Dropdown>
        <DropdownToggle variant="secondary">
          {sourceName || t("sdl.downloads.toolbar.sourceAll")}
        </DropdownToggle>
        <DropdownMenu>
          <DropdownItem
            active={!params.source}
            onClick={() => onChange({ source: "" }, true)}
          >
            {t("sdl.downloads.toolbar.sourceAll")}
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
      <Dropdown>
        <DropdownToggle variant="secondary">
          {params.downloader
            ? downloaderLabel(params.downloader)
            : t("sdl.downloads.toolbar.downloaderAll")}
        </DropdownToggle>
        <DropdownMenu>
          <DropdownItem
            active={!params.downloader}
            onClick={() => onChange({ downloader: "" }, true)}
          >
            {t("sdl.downloads.toolbar.downloaderAll")}
          </DropdownItem>
          {props.downloaders.map((id) => (
            <DropdownItem
              key={id}
              active={id === params.downloader}
              onClick={() => onChange({ downloader: id }, true)}
            >
              {downloaderLabel(id)}
            </DropdownItem>
          ))}
        </DropdownMenu>
      </Dropdown>
      <Dropdown>
        <DropdownToggle variant="secondary">
          {status ? (
            <span className="sdl-dl-status-option">
              <span
                className={`sdl-dl-dot text-${GROUP_VARIANTS[status]}`}
                aria-hidden="true"
              />
              {groupLabel(status)}
            </span>
          ) : (
            t("sdl.downloads.toolbar.statusAll")
          )}
        </DropdownToggle>
        <DropdownMenu>
          <DropdownItem
            active={!status}
            onClick={() => onChange({ statuses: [] }, true)}
          >
            <span className="sdl-dl-status-option">
              <span className="sdl-dl-dot-spacer" aria-hidden="true" />
              {t("sdl.downloads.toolbar.statusAll")}
            </span>
          </DropdownItem>
          {DOWNLOAD_GROUPS.map((group) => (
            <DropdownItem
              key={group}
              active={group === status}
              onClick={() => onChange({ statuses: [group] }, true)}
            >
              <span className="sdl-dl-status-option">
                <span
                  className={`sdl-dl-dot text-${GROUP_VARIANTS[group]}`}
                  aria-hidden="true"
                />
                {groupLabel(group)}
              </span>
            </DropdownItem>
          ))}
        </DropdownMenu>
      </Dropdown>
    </ButtonToolbar>
  );
}
