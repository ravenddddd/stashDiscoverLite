/**
 * The scene modal's indexer search: the bar, the result list and its
 * paging.
 *
 * The panel owns everything a search produces — the results, the page and the
 * error — because a modal rebuild is meant to drop them. The action row's
 * "Search Resources" button only leaves a request in `search-state`, which is
 * also where the "a search is running" flag comes from.
 */
import { type CategoryOption, indexerCaps } from "@/api/caps";
import { indexerSites } from "@/api/indexers";
import {
  pluginErrorCode,
  pluginErrorMessage,
  runPluginOp,
} from "@/api/plugin-op";
import {
  pluginSettingsSnapshot,
  readPluginSettings,
  writePluginSettings,
} from "@/config/plugin-settings";
import {
  settingEnum,
  settingText,
  settingValue,
} from "@/config/settings-registry";
import { INDEXER_IDS, INDEXER_SPECS, indexerSpec } from "@/config/indexers";
import {
  DOWNLOADER_IDS,
  DOWNLOADER_SPECS,
  downloaderSpec,
} from "@/config/downloaders";
import {
  downloadProfiles,
  providerOf,
  resolveDownloadProfile,
  showChooserFor,
} from "@/config/download-profiles";
import { relativeAge } from "@/lib/dates";
import { integrationsOf } from "@/config/integrations";
import copyTextToClipboard from "copy-text-to-clipboard";
import { t } from "@/lib/i18n";
import { Pagination } from "@/native/Pagination";
import {
  Alert,
  Badge,
  Button,
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
  FormControl,
  Icon,
  Spinner,
  Table,
  faDownload,
  faFilter,
  faLink,
  faMagnifyingGlass,
} from "@/native/stash";
import { React } from "@/ui/react";
import { usePluginSettings } from "@/ui/use-plugin-settings";
import { DownloadChoiceDialog } from "./download-choice";
import { Tip } from "@/ui/tip";
import { type ColumnKey } from "../search-columns";
import {
  type SearchAdvanced,
  type SortDirection,
  type SortKey,
  STANDARD_CATEGORIES,
  defaultAdvanced,
  filterResults,
  sortResults,
} from "../search-advanced";
import {
  advancedFor,
  pruneIndexers,
  readPrefs,
  readSource,
  saveAdvancedState,
  sourceKeyOf,
  type IndexerProvider,
} from "../search-advanced-storage";
import {
  type SearchQuery,
  searchKindLabel,
  searchKindOf,
  searchQueries,
} from "../search-query";
import {
  type IndexerOption,
  type ProviderUsage,
  SearchAdvancedPanel,
} from "./search-advanced-panel";
import {
  type SearchNotice,
  type SearchPayload,
  type SearchResource,
  setIndexerDown,
  setSearchLoading,
  useModalSearch,
} from "../search-state";
import { type DownloadRow, listDownloads, sceneKeyOf } from "@/api/downloads";

interface SearchResults {
  items: SearchResource[];
  count: number;
  /** How many rows the backend actually sent (for the truncation hint). */
  shown: number;
  truncated: boolean;
  query: string;
}

export interface SearchPanelHandlers {
  /** The plugin's toast, still owned by `main.ts`. */
  toast(text: string, options?: Record<string, unknown>): void;
}

let handlers: SearchPanelHandlers | null = null;

export function setSearchPanelHandlers(next: SearchPanelHandlers): void {
  handlers = next;
}

function modalBody(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".sdl-scene-modal .modal-body");
}

/** The search section is the last one, so its status has to be scrolled to. */
function scrollToBottom(): void {
  const body = modalBody();
  if (!body) return;
  try {
    body.scrollTo({ top: body.scrollHeight, behavior: "smooth" });
  } catch {
    body.scrollTop = body.scrollHeight;
  }
}

/** The bar and its results move to the top of the dialog together. */
function scrollToAnchor(anchor: HTMLElement | null): void {
  const body = modalBody();
  if (!body || !anchor) return;
  const delta =
    anchor.getBoundingClientRect().top - body.getBoundingClientRect().top;
  const top = body.scrollTop + delta - 8;
  try {
    body.scrollTo({ top, behavior: "smooth" });
  } catch {
    body.scrollTop = top;
  }
}

function SearchBar(props: {
  barRef: { current: HTMLDivElement | null };
  inputRef: { current: HTMLInputElement | null };
  value: string;
  candidates: SearchQuery[];
  advancedOpen: boolean;
  onChange(next: string): void;
  onPick(candidate: SearchQuery): void;
  onSubmit(): void;
  onToggleAdvanced(): void;
}): unknown {
  const currentKind = searchKindOf(props.candidates, props.value.trim());
  const label = currentKind
    ? searchKindLabel(currentKind)
    : t("search.kind.custom");
  return (
    <div className="sdl-search-bar" data-sdl-search-bar="" ref={props.barRef}>
      <div className="clearable-input-group search-term-input">
        <FormControl
          ref={props.inputRef}
          type="text"
          className="clearable-text-field"
          data-sdl-search-input=""
          value={props.value}
          placeholder={t("search.placeholder")}
          onInput={(event: { target: { value: string } }) =>
            props.onChange(event.target.value)
          }
          onKeyDown={(event: { key: string; preventDefault(): void }) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            props.onSubmit();
          }}
        />
      </div>
      <Dropdown className="sdl-search-kind">
        <DropdownToggle variant="secondary" data-sdl-search-kind="">
          {label}
        </DropdownToggle>
        <DropdownMenu className="sdl-search-kind-menu">
          {props.candidates.map((candidate) => (
            <DropdownItem
              key={`${candidate.kind}-${candidate.q}`}
              className="sdl-search-kind-item"
              active={candidate.q === props.value.trim()}
              title={candidate.q}
              onClick={() => props.onPick(candidate)}
            >
              <span className="sdl-search-kind-label">
                {searchKindLabel(candidate.kind) || candidate.kind}
              </span>
              <span className="text-muted sdl-search-kind-q">
                {candidate.q}
              </span>
            </DropdownItem>
          ))}
        </DropdownMenu>
      </Dropdown>
      <Button variant="primary" onClick={props.onSubmit}>
        <Icon icon={faMagnifyingGlass} className="mr-2" />
        {t("search.search")}
      </Button>
      <Tip label={t("search.advanced")}>
        <Button
          variant="secondary"
          active={props.advancedOpen}
          aria-label={t("search.advanced")}
          aria-expanded={props.advancedOpen}
          onClick={props.onToggleAdvanced}
        >
          <Icon icon={faFilter} />
        </Button>
      </Tip>
    </div>
  );
}

function CopyMagnetButton(props: { magnet: string }): unknown {
  const [state, setState] = React.useState<"idle" | "ok">("idle");
  const onClick = () => {
    if (copyTextToClipboard(props.magnet)) {
      setState("ok");
      setTimeout(() => setState("idle"), 2000);
      return;
    }
    handlers?.toast(t("search.copyFailed"), { variant: "danger" });
  };
  const label = state === "ok" ? t("search.copied") : t("search.copyMagnet");
  return (
    <Tip label={label}>
      <Button
        size="sm"
        variant={state === "ok" ? "success" : "secondary"}
        aria-label={label}
        onClick={onClick}
      >
        <Icon icon={faLink} />
      </Button>
    </Tip>
  );
}

/** The statuses that do not lock: a failed or lost download may be retried. */
const RETRYABLE_DOWNLOAD = new Set<string>(["error", "unknown"]);

/** The catalog key of the label a locked push shows. */
function lockedLabelKey(status: string): string {
  if (status === "downloading") return "search.lockedDownloading";
  if (status === "done" || status === "importing") return "search.lockedDone";
  if (status === "imported") return "search.lockedImported";
  return "search.lockedUntracked";
}

function PushButton(props: {
  magnet?: string | null;
  link?: string | null;
  title?: string | null;
  /** The scene the push is for; a push without one is not tracked. */
  scene: { endpoint: string; sceneId: string; code: string } | null;
  /** The scene's ledger row, when it already has a download. */
  download: DownloadRow | null;
  /** The push landed: the panel re-reads the row. */
  onPushed(): void;
}): unknown {
  const [state, setState] = React.useState<"idle" | "pushing" | "ok" | "err">(
    "idle"
  );
  const [choosing, setChoosing] = React.useState(false);
  const settings = usePluginSettings();
  const showChooser = showChooserFor(settings, providerOf(settings));
  const profiles = downloadProfiles(settings);
  const resolved = resolveDownloadProfile(
    settings,
    props.scene?.endpoint ?? ""
  );
  const push = (profileId?: string) => {
    if (state !== "idle" && state !== "err") return;
    setState("pushing");
    runPluginOp<{ downloader?: string; tracked?: boolean }>({
      mode: "push_download",
      magnet: props.magnet ?? "",
      link: props.link ?? "",
      endpoint: props.scene?.endpoint ?? "",
      scene_id: props.scene?.sceneId ?? "",
      title: props.title ?? "",
      code: props.scene?.code ?? "",
      profile_id: profileId ?? "",
    }).then(
      (result: { downloader?: string } | null | undefined) => {
        setState("ok");
        const name = String(result?.downloader || "");
        handlers?.toast(
          t("search.pushSucceeded", name ? { downloader: name } : undefined)
        );
        props.onPushed();
        setTimeout(() => setState("idle"), 2500);
      },
      (error: unknown) => {
        setState("err");
        handlers?.toast(
          t("search.pushFailed", { message: pluginErrorMessage(error) }),
          { variant: "danger" }
        );
        setTimeout(() => setState("idle"), 3000);
      }
    );
  };
  const onClick = () => push();

  // One download per scene: a live row locks the push, while search, copy and
  // the source link keep working.
  if (props.download && !RETRYABLE_DOWNLOAD.has(props.download.status)) {
    const locked = t(lockedLabelKey(props.download.status));
    return (
      <Badge variant="secondary" className="sdl-push-locked" title={locked}>
        {locked}
      </Badge>
    );
  }

  const label =
    state === "pushing"
      ? t("search.pushing")
      : state === "ok"
        ? t("search.pushed")
        : state === "err"
          ? t("search.pushFailedLabel")
          : t("search.push");
  const variant =
    state === "ok" ? "success" : state === "err" ? "danger" : "primary";

  return (
    <>
      <span className="sdl-push-split">
        <Tip label={label}>
          <Button
            size="sm"
            variant={variant}
            disabled={state === "pushing"}
            aria-label={label}
            className="sdl-push-main"
            onClick={onClick}
          >
            <Icon icon={faDownload} />
          </Button>
        </Tip>
        {showChooser ? (
          <Button
            size="sm"
            variant={variant}
            className="sdl-push-caret"
            aria-label={t("dp.download.pushTitle")}
            onClick={() => setChoosing(true)}
          >
            ▾
          </Button>
        ) : null}
      </span>
      {choosing ? (
        <DownloadChoiceDialog
          profiles={profiles}
          initialId={resolved.profile?.id ?? ""}
          provider={providerOf(settings)}
          onPick={(id) => {
            setChoosing(false);
            push(id);
          }}
          onClose={() => setChoosing(false)}
        />
      ) : null}
    </>
  );
}

/**
 * The badge's continuous red→amber→green ramp. `factor` is Torznab's
 * downloadvolumefactor clamped to 0..1 (1 = full price); lightness and
 * saturation stay fixed so white text keeps its contrast across the range.
 */
function badgeBackground(factor: number): string {
  const discount = 1 - factor;
  const hue =
    discount <= 0.5 ? 10 + discount * 60 : 40 + (discount - 0.5) * 210;
  return `hsl(${Math.round(hue)}, 42%, 45%)`;
}

/** One result, as a row of Stash's native striped table list. */
function ResultRow(props: {
  res: SearchResource;
  hiddenColumns: ColumnKey[];
  /** The downloader switch: off means there is nowhere to push to. */
  downloaderOn: boolean;
  /** The scene every result in this panel belongs to. */
  scene: { endpoint: string; sceneId: string; code: string } | null;
  /** The scene's download, when it already has one. */
  download: DownloadRow | null;
  onPushed(): void;
}): unknown {
  const res = props.res;
  const shows = (key: ColumnKey) => !props.hiddenColumns.includes(key);
  const title = res.title || t("search.untitled");
  const source = res.indexer || res.tracker || "";
  const seeders =
    typeof res.seeders === "number" && res.seeders >= 0 ? res.seeders : "";
  const leechers =
    typeof res.leechers === "number" && res.leechers >= 0 ? res.leechers : "";
  const volume = res.download_volume;
  const known = typeof volume === "number" && volume >= 0;
  const factor = known ? Math.min(1, volume) : null;
  const discount =
    factor === null
      ? 0
      : factor === 0
        ? 100
        : factor < 1
          ? Math.min(99, Math.max(1, Math.round((1 - factor) * 100)))
          : 0;

  return (
    <tr className="sdl-search-item">
      {shows("badge") ? (
        <td className="sdl-search-badge-cell">
          {factor === null ? (
            <Badge
              variant="secondary"
              className="sdl-search-badge sdl-search-badge-unknown"
            >
              ???
            </Badge>
          ) : (
            <Badge
              className="sdl-search-badge"
              style={{ backgroundColor: badgeBackground(factor) }}
            >
              {discount === 0 ? "100%" : `-${discount}%`}
            </Badge>
          )}
        </td>
      ) : null}
      <td className="sdl-search-item-title" title={res.title || ""}>
        {title}
      </td>
      {shows("indexer") ? (
        <td className="sdl-search-item-indexer" title={source}>
          {source}
        </td>
      ) : null}
      {shows("age") ? (
        <td className="text-end sdl-search-item-age">
          {relativeAge(res.pub_date) || "—"}
        </td>
      ) : null}
      {shows("size") ? (
        <td className="text-end sdl-search-item-size">
          {res.size_human || ""}
        </td>
      ) : null}
      {shows("seeders") ? (
        <td className="text-end sdl-search-item-seeders">{seeders}</td>
      ) : null}
      {shows("leechers") ? (
        <td className="text-end sdl-search-item-leechers">{leechers}</td>
      ) : null}
      <td className="sdl-search-item-actions">
        {res.magnet ? <CopyMagnetButton magnet={res.magnet} /> : null}
        {!res.magnet && res.link ? (
          <Tip label={t("search.openLink")}>
            <Button
              as="a"
              href={res.link}
              target="_blank"
              rel="noopener noreferrer"
              size="sm"
              variant="secondary"
              aria-label={t("search.openLink")}
            >
              <Icon icon={faLink} />
            </Button>
          </Tip>
        ) : null}
        {props.downloaderOn && (res.magnet || res.link) ? (
          <PushButton
            magnet={res.magnet}
            link={res.link}
            title={res.title}
            scene={props.scene}
            download={props.download}
            onPushed={props.onPushed}
          />
        ) : null}
      </td>
    </tr>
  );
}

function Notices(props: { notices: SearchNotice[] }): unknown {
  return (
    <>
      {props.notices.map((notice) => (
        <Alert
          key={String(notice.id)}
          variant={notice.type === "error" ? "danger" : "info"}
        >
          {notice.text}
        </Alert>
      ))}
    </>
  );
}

/** Display names for the provider kinds; the settings hold the slugs. */
const INDEXER_NAMES: Record<string, string> = Object.fromEntries(
  INDEXER_SPECS.map((spec) => [spec.id, spec.name])
);
const DOWNLOADER_NAMES: Record<string, string> = Object.fromEntries(
  DOWNLOADER_SPECS.map((spec) => [spec.id, spec.name])
);

export function SearchPanel(): unknown {
  const store = useModalSearch();
  const targetItem = store.target?.item as
    | { endpoint?: unknown; scene?: { id?: unknown; code?: unknown } }
    | null
    | undefined;
  const targetScene = store.target?.scene ?? null;
  const sceneEndpoint = String(targetItem?.endpoint ?? "");
  const rawSceneId = targetItem?.scene?.id;
  const sceneId =
    rawSceneId !== undefined && rawSceneId !== null ? String(rawSceneId) : "";
  const scene =
    sceneEndpoint && sceneId
      ? {
          endpoint: sceneEndpoint,
          sceneId,
          code: String(targetScene?.code ?? targetItem?.scene?.code ?? ""),
        }
      : null;
  const sceneKey = scene ? sceneKeyOf(scene.endpoint, scene.sceneId) : "";
  const [download, setDownload] = React.useState<DownloadRow | null>(null);
  const [downloadTick, setDownloadTick] = React.useState(0);
  React.useEffect(() => {
    if (!sceneKey) {
      setDownload(null);
      return;
    }
    let live = true;
    listDownloads([sceneKey])
      .then((rows) => {
        if (live) setDownload(rows[0] ?? null);
      })
      .catch(() => {
        // A failed read must not hide the push: an unknown lock is no lock.
        if (live) setDownload(null);
      });
    return () => {
      live = false;
    };
  }, [sceneKey, downloadTick]);

  const [input, setInput] = React.useState("");
  const [candidates, setCandidates] = React.useState<SearchQuery[]>([]);
  const [results, setResults] = React.useState<SearchResults | null>(null);
  const [page, setPage] = React.useState(1);
  const [searching, setSearching] = React.useState(false);
  // The stored shape is keyed by this scene's source and the indexer provider:
  // a site id means nothing to the other provider.
  const settings = usePluginSettings();
  const provider = settingEnum(settings, "indexerType");
  const [advanced, setAdvanced] = React.useState<SearchAdvanced>(() =>
    advancedFor(
      readSource(settings, sceneEndpoint),
      readPrefs(settings),
      provider
    )
  );
  const [hiddenColumns, setHiddenColumns] = React.useState<ColumnKey[]>(
    () => readPrefs(settings).hiddenColumns
  );
  const [advancedOpen, setAdvancedOpen] = React.useState(false);
  const [remoteIndexers, setRemoteIndexers] = React.useState<
    IndexerOption[] | null
  >(null);
  const [caps, setCaps] = React.useState<Record<string, CategoryOption[]>>({});
  // The site list whose caps are already in `caps`; readiness has to be part
  // of the render state, or the prune effect runs one commit too early.
  const [capsLoadedKey, setCapsLoadedKey] = React.useState("");

  // Writes are debounced: ticking five categories should not make five
  // `configurePlugin` writes. Unmount, and a provider/source change, flush.
  const pendingSave = React.useRef<{
    endpoint: string;
    provider: IndexerProvider;
    advanced: SearchAdvanced;
    hiddenColumns: ColumnKey[];
  } | null>(null);
  const saveTimer = React.useRef<number | null>(null);

  const flushAdvanced = React.useCallback(() => {
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const pending = pendingSave.current;
    if (!pending) return;
    pendingSave.current = null;
    void saveAdvancedState(
      pending.endpoint,
      pending.provider,
      pending.advanced,
      pending.hiddenColumns
    );
  }, []);

  const scheduleSave = React.useCallback(
    (next: SearchAdvanced, columns: ColumnKey[]) => {
      pendingSave.current = {
        endpoint: sceneEndpoint,
        provider,
        advanced: next,
        hiddenColumns: columns,
      };
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(flushAdvanced, 550);
    },
    [sceneEndpoint, provider, flushAdvanced]
  );

  React.useEffect(() => () => flushAdvanced(), [flushAdvanced]);

  // The settings arrive after the first render; hydrate once. After that the
  // panel is the writer, so another tab's change is not followed (the next
  // change here would overwrite it anyway).
  const settingsReady = pluginSettingsSnapshot() !== null;
  const sceneProviderKey = `${sourceKeyOf(sceneEndpoint)}|${provider}`;
  const loadedKey = React.useRef("");
  const needsLoad = React.useRef(true);
  React.useEffect(() => {
    if (loadedKey.current !== sceneProviderKey) {
      flushAdvanced();
      loadedKey.current = sceneProviderKey;
      needsLoad.current = true;
      // Another source is another selection: drop the one on screen until
      // the stored slice answers, so the old ids never reach a new request.
      setAdvanced((previous) => ({
        ...previous,
        categories: [],
        indexers: [],
        onlyXxx: false,
      }));
    }
    if (!needsLoad.current || !settingsReady) return;
    needsLoad.current = false;
    const prefs = readPrefs(settings);
    setAdvanced(
      advancedFor(readSource(settings, sceneEndpoint), prefs, provider)
    );
    setHiddenColumns(prefs.hiddenColumns);
  }, [sceneProviderKey, settings, settingsReady, flushAdvanced]);

  const updateAdvanced = (next: SearchAdvanced) => {
    setAdvanced(next);
    scheduleSave(next, hiddenColumns);
  };

  const updateHiddenColumns = (next: ColumnKey[]) => {
    setHiddenColumns(next);
    let nextAdvanced = advanced;
    // A header that just disappeared must not keep ordering invisible rows.
    if (advanced.sortKey && next.includes(advanced.sortKey)) {
      nextAdvanced = { ...advanced, sortKey: "" };
      setAdvanced(nextAdvanced);
    }
    scheduleSave(nextAdvanced, next);
  };

  const runRef = React.useRef(0);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const barRef = React.useRef<HTMLDivElement | null>(null);

  // Another indexer answers a different search: the rows on screen belong to
  // the old one. The query stays in the bar for a second press.
  const previousProvider = React.useRef(provider);
  React.useEffect(() => {
    if (previousProvider.current === provider) return;
    previousProvider.current = provider;
    runRef.current += 1;
    setResults(null);
    setPage(1);
    setSearching(false);
    setSearchLoading(false);
  }, [provider]);

  const runSearch = (rawQuery: string) => {
    const query = rawQuery.trim();
    if (!query) {
      inputRef.current?.focus();
      return;
    }
    const run = ++runRef.current;
    setInput(query);
    setResults(null);
    setPage(1);
    setSearching(true);
    setSearchLoading(true);
    scrollToBottom();

    runPluginOp<SearchPayload>({
      mode: "search",
      query,
      cat: advanced.categories.join(","),
      indexers: advanced.indexers,
    })
      .then((payload) => {
        if (run !== runRef.current) return;
        const data = payload ?? {};
        const effective = String(data.query || query);
        const raw = data.results ?? [];
        // A search that answers proves the indexer is back (the settings may have
        // been fixed while the dialog stayed open).
        setIndexerDown(false);
        setResults({
          items: raw,
          count: typeof data.count === "number" ? data.count : 0,
          shown: raw.length,
          truncated: Boolean(data.truncated),
          query: effective,
        });
      })
      .catch((failure: unknown) => {
        if (run !== runRef.current) return;
        // A connection failure is not a row in the results: the toast says
        // what went wrong, and the action row stops offering a search it
        // cannot complete until the settings change.
        const code = pluginErrorCode(failure);
        setIndexerDown(!!code?.startsWith("indexer."));
        handlers?.toast(
          t("search.failed", { message: pluginErrorMessage(failure) }),
          { variant: "danger" }
        );
      })
      .then(() => {
        if (run !== runRef.current) return;
        setSearching(false);
        setSearchLoading(false);
      });
  };

  // An external request from the action row: pick the query, then run.
  const requestSeq = store.request ? store.request.seq : 0;
  React.useEffect(() => {
    const request = store.request;
    if (!request) return;
    const scene = store.target?.scene ?? null;
    const list = searchQueries(scene);
    setCandidates(list);
    const primary = list[0] ?? null;
    // A second press reuses the bar's text (it may have been edited).
    const query = request.query ?? (input.trim() || primary?.q || "");
    if (!query) {
      handlers?.toast(t("search.noQuery"), { variant: "danger" });
      setSearchLoading(false);
      return;
    }
    runSearch(query);
    // `input` is read as of the request, not tracked: rerunning on every
    // keystroke would fire a search per character.
  }, [requestSeq]);

  // The results are taller than the "searching" line: realign after they land
  // (and after every page change, as the old DOM version did).
  React.useEffect(() => {
    if (!results) return;
    scrollToAnchor(barRef.current);
  }, [results, page]);

  const showBar = Boolean(store.request);

  // The two integrations have switches in the plugin settings. Read once per
  // panel (the settings module caches): an off indexer has no search bar, an
  // off downloader has no push button. Optimistic until the answer arrives so
  // a configured setup does not flash an empty bar.
  const [integrations, setIntegrations] = React.useState({
    indexer: true,
    downloader: true,
  });
  React.useEffect(() => {
    let live = true;
    readPluginSettings()
      .then((cfg) => {
        if (live) setIntegrations(integrationsOf(cfg));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  // Which provider a switch would use, before the settings say it does. The
  // downloader switch changes where pushes go, not the search itself.
  const downloader = String(settingValue(settings, "downloaderType") ?? "")
    .trim()
    .toLowerCase();
  const configuredIndexer = (type: string): boolean => {
    const spec = indexerSpec(type);
    if (!spec) return false;
    const url = settingText(settings, spec.urlKey).trim();
    if (!url) return false;
    return (
      !spec.keyRequired || Boolean(settingText(settings, spec.keyKey).trim())
    );
  };
  const configuredDownloader = (type: string): boolean => {
    const spec = downloaderSpec(type);
    return !!spec && Boolean(settingText(settings, spec.urlKey).trim());
  };

  // The write is the switch: nothing moves until the settings answer, so a
  // failed write leaves the panel on the provider it was using.
  const switchProvider = async (
    kind: "indexer" | "downloader",
    type: string
  ): Promise<void> => {
    const names = kind === "indexer" ? INDEXER_NAMES : DOWNLOADER_NAMES;
    const name = names[type] ?? type;
    const configured =
      kind === "indexer" ? configuredIndexer(type) : configuredDownloader(type);
    if (!configured) {
      handlers?.toast(t("search.advanced.notConfigured", { provider: name }), {
        variant: "danger",
      });
      return;
    }
    try {
      await writePluginSettings(
        kind === "indexer"
          ? { indexerType: type, indexerEnabled: true }
          : { downloaderType: type, downloaderEnabled: true }
      );
      handlers?.toast(t("search.advanced.switched", { provider: name }));
    } catch {
      handlers?.toast(t("search.advanced.switchFailed"), {
        variant: "danger",
      });
    }
  };

  const usage: ProviderUsage = {
    indexer: {
      type: provider,
      name: INDEXER_NAMES[provider] ?? provider,
      status: !integrations.indexer
        ? "off"
        : configuredIndexer(provider)
          ? "on"
          : "missing",
    },
    downloader: {
      type: downloader,
      name: DOWNLOADER_NAMES[downloader] ?? downloader,
      status: !integrations.downloader
        ? "off"
        : configuredDownloader(downloader)
          ? "on"
          : "missing",
    },
    indexers: INDEXER_IDS.map((type) => ({
      type,
      name: INDEXER_NAMES[type] ?? type,
      status: configuredIndexer(type) ? "on" : "missing",
    })),
    downloaders: DOWNLOADER_IDS.map((type) => ({
      type,
      name: DOWNLOADER_NAMES[type] ?? type,
      status: configuredDownloader(type) ? "on" : "missing",
    })),
    onSwitchIndexer: (type) => void switchProvider("indexer", type),
    onSwitchDownloader: (type) => void switchProvider("downloader", type),
  };

  // Fetch the advanced options as soon as the search bar exists, not when the
  // panel is first opened: waiting until then made the first open flash.
  React.useEffect(() => {
    if (!showBar || !integrations.indexer) return;
    let live = true;
    // Another provider has another site list; the old one is not a fallback.
    setRemoteIndexers(null);
    indexerSites(provider).then((list) => {
      if (live) setRemoteIndexers(list);
    });
    return () => {
      live = false;
    };
  }, [showBar, integrations.indexer, provider]);

  // A site from another provider (or one the indexer no longer has) would
  // make the request fail; the list that just arrived is the authority.
  React.useEffect(() => {
    if (!remoteIndexers?.length || !advanced.indexers.length) return;
    const kept = pruneIndexers(advanced.indexers, remoteIndexers);
    if (kept.length !== advanced.indexers.length) {
      updateAdvanced({ ...advanced, indexers: kept });
    }
    // The stored selection is the only input; re-running on the prune it
    // just made would loop.
  }, [remoteIndexers]);

  // Caps belong to the provider's ids; a switch starts from nothing.
  React.useEffect(() => {
    setCaps({});
    setCapsLoadedKey("");
  }, [provider]);

  const indexerOptions: IndexerOption[] = React.useMemo(() => {
    const seen = new Map<string, string>();
    for (const indexer of remoteIndexers ?? []) {
      seen.set(indexer.id, indexer.name);
    }
    for (const item of results?.items ?? []) {
      const id = String(item.indexer_id || item.indexer || "");
      if (!id || seen.has(id)) continue;
      seen.set(id, String(item.indexer || id));
    }
    return [...seen].map(([id, name]) => ({ id, name }));
  }, [results, remoteIndexers]);

  // Sites decide which categories exist: the union of the selected sites'
  // caps, or Newznab's standard list when the provider has no sites and no
  // caps answer. A provider without a site list asks for its one implicit
  // site, keyed by "".
  const providerSpec = indexerSpec(provider);
  const capIds = React.useMemo(
    () =>
      advanced.indexers.length
        ? advanced.indexers
        : providerSpec && !providerSpec.hasSites
          ? [""]
          : [],
    [advanced.indexers, providerSpec]
  );
  const indexerKey = capIds.join(",");

  React.useEffect(() => {
    if (!showBar || !capIds.length) return;
    let live = true;
    indexerCaps(capIds).then((next) => {
      if (!live) return;
      setCaps((previous) => ({ ...previous, ...next }));
      setCapsLoadedKey(capIds.join(","));
    });
    return () => {
      live = false;
    };
  }, [indexerKey, showBar]);

  const capsLoading = capIds.length > 0 && capsLoadedKey !== indexerKey;

  const allCategories = React.useMemo(() => {
    if (!advanced.indexers.length) {
      // A provider without sites still has its own caps under the empty id.
      if (providerSpec && !providerSpec.hasSites) {
        return caps[""]?.length ? caps[""] : STANDARD_CATEGORIES;
      }
      return STANDARD_CATEGORIES;
    }
    const seen = new Map<string, CategoryOption>();
    for (const id of advanced.indexers) {
      for (const category of caps[id] ?? []) {
        if (!seen.has(category.id)) seen.set(category.id, category);
      }
    }
    return [...seen.values()];
  }, [advanced.indexers, caps, providerSpec]);

  // The XXX shortcut narrows the picker itself: other categories are hidden,
  // not filtered out of the results.
  const categoryOptions = React.useMemo(
    () =>
      advanced.onlyXxx
        ? allCategories.filter((category) => category.id.startsWith("60"))
        : allCategories,
    [allCategories, advanced.onlyXxx]
  );

  // A category that the current sites do not list would filter invisibly.
  // Pruning waits until the caps of this exact site list are in hand, so a
  // site switch does not drop choices that are about to arrive.
  React.useEffect(() => {
    if (capsLoading) return;
    const allowed = new Set(categoryOptions.map((category) => category.id));
    const kept = advanced.categories.filter((id) => allowed.has(id));
    if (kept.length !== advanced.categories.length) {
      updateAdvanced({ ...advanced, categories: kept });
    }
  }, [capsLoading, categoryOptions]);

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
      <Notices notices={store.notices} />

      {showBar ? (
        integrations.indexer ? (
          <>
            <SearchBar
              barRef={barRef}
              inputRef={inputRef}
              value={input}
              candidates={candidates}
              advancedOpen={advancedOpen}
              onChange={setInput}
              onPick={(candidate) => runSearch(candidate.q)}
              onSubmit={() => runSearch(input)}
              onToggleAdvanced={() => setAdvancedOpen((open) => !open)}
            />
            {advancedOpen ? (
              <SearchAdvancedPanel
                value={advanced}
                indexers={indexerOptions}
                categories={categoryOptions}
                categoriesLoading={capsLoading}
                hiddenColumns={hiddenColumns}
                onHiddenColumnsChange={updateHiddenColumns}
                onChange={updateAdvanced}
                onReset={() => updateAdvanced(defaultAdvanced())}
                usage={usage}
              />
            ) : null}
          </>
        ) : (
          <div className="sdl-search-off">{t("search.indexerOff")}</div>
        )
      ) : null}

      {searching ? (
        <div className="sdl-search-loading">
          <Spinner animation="border" role="status">
            <span className="sr-only">
              {t("search.loading", {
                provider: INDEXER_NAMES[provider] ?? provider,
                query: input,
              })}
            </span>
          </Spinner>
        </div>
      ) : null}

      {results && !searching ? (
        <>
          <h6 className="sdl-search-header">
            {visible.length !== results.items.length
              ? t("search.resultsFiltered", {
                  shown: visible.length,
                  total: results.items.length,
                })
              : t("search.results", { count: visible.length })}
          </h6>

          {results.truncated ? (
            <div className="sdl-search-truncated text-muted">
              {t("search.truncated", {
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
                      {sortButton(t("search.col.title"), "title")}
                    </th>
                    {hiddenColumns.includes("indexer") ? null : (
                      <th>{t("search.col.indexer")}</th>
                    )}
                    {hiddenColumns.includes("age") ? null : (
                      <th className="text-end">
                        {sortButton(t("search.col.age"), "age")}
                      </th>
                    )}
                    {hiddenColumns.includes("size") ? null : (
                      <th className="text-end">
                        {sortButton(t("search.col.size"), "size")}
                      </th>
                    )}
                    {hiddenColumns.includes("seeders") ? null : (
                      <th className="text-end">
                        {sortButton(t("search.col.seeders"), "seeders")}
                      </th>
                    )}
                    {hiddenColumns.includes("leechers") ? null : (
                      <th className="text-end">
                        {sortButton(t("search.col.leechers"), "leechers")}
                      </th>
                    )}
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((res, index) => (
                    <ResultRow
                      key={`${start + index}`}
                      res={res}
                      hiddenColumns={hiddenColumns}
                      downloaderOn={integrations.downloader}
                      scene={scene}
                      download={download}
                      onPushed={() => setDownloadTick((tick) => tick + 1)}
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
