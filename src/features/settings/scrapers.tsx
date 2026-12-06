// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The media-scraper chain: the rules in order, their media, and whether each
 * side can reach the media hosts.
 *
 * The browser check is deliberately coarse — one answer per host, reused for a
 * day — because the question is "can this browser see DMM at all", not "is
 * this one gallery complete". The modal applies the same verdict when it
 * decides between a source URL and the backend's cache. The backend check is
 * a HEAD from the Stash host, so a rule cannot look healthy in one column
 * while the side that actually scrapes is cut off.
 *
 * Only shots are checked. Stash's page CSP allows images from any host but
 * restricts media to `blob:` and same-origin URLs, so an external trailer
 * cannot play in the page at all and is always cached by the backend.
 */
import {
  scraperCheck,
  scraperRules,
  type BackendVerdict,
  type ScraperMedia,
  type ScraperRule,
  type ScraperShots,
} from "@/api/scrapers";
import {
  readPluginSettings,
  writePluginSetting,
} from "@/config/plugin-settings";
import { settingBool, settingEnum } from "@/config/settings-registry";
import {
  readBackendRecords,
  saveBackendRecords,
  type BackendRecords,
} from "@/config/scraper-backend";
import { moveRule, saveChain } from "@/config/scraper-chain";
import { ageText } from "@/lib/age";
import { t } from "@/lib/i18n";
import {
  hostnameOf,
  hostVerdict,
  testHost,
  useHostVerdicts,
  type HostVerdict,
} from "@/stores/scraper-network";
import {
  Badge,
  Button,
  Collapse,
  faChevronDown,
  faChevronUp,
  FormControl,
  FormSwitch,
  Icon,
  OverlayTrigger,
  Tooltip,
} from "@/native/stash";
import { React } from "@/ui/react";
import Sortable from "sortablejs";
import { Setting, SettingSection } from "./fields/setting-section";
import { checkState, routeOf, type Check, type Route } from "./scrapers-state";

const KINDS = ["shots", "trailer"] as const;
type Kind = (typeof KINDS)[number];
const SCOPES = ["all", "shots", "trailers", "off"] as const;
type Scope = (typeof SCOPES)[number];
const ROUTES = ["prefer-direct", "prefer-cache", "direct", "cache"] as const;
type ShotsRoute = (typeof ROUTES)[number];

function mediaScopeOf(settings: Record<string, unknown>): Scope {
  return settingEnum(settings, "mediaScope") as Scope;
}

function shotsRouteOf(settings: Record<string, unknown>): ShotsRoute {
  return settingEnum(settings, "shotsRoute") as ShotsRoute;
}

/** Whether a media kind runs under the scope. */
function kindOn(scope: Scope, kind: Kind): boolean {
  return scope === "all" || scope === (kind === "shots" ? "shots" : "trailers");
}

interface Target {
  host: string;
  sample: string;
}

/**
 * The auto shot hosts this browser must reach, one entry per host.
 *
 * Trailers are not here: their media cannot be loaded or fetched under
 * Stash's CSP, so they are always backend-cached. An auto gallery without a
 * stored still has nothing stable to probe; its host stays unchecked and the
 * modal's first real image settles it.
 */
function targetsFor(rules: ScraperRule[]): Target[] {
  const seen = new Map<string, Target>();
  for (const rule of rules) {
    const media = rule.shots;
    if (media?.cache !== "auto" || !media.sample) continue;
    const host = hostnameOf(media.sample);
    if (!host || seen.has(host)) continue;
    seen.set(host, { host, sample: media.sample });
  }
  return [...seen.values()];
}

/** The enabled media's hosts, deduplicated, in rule order. */
function declaredHosts(rules: ScraperRule[], scope: Scope): string[] {
  const seen = new Set<string>();
  for (const rule of rules) {
    for (const kind of KINDS) {
      if (!kindOn(scope, kind)) continue;
      for (const host of rule[kind]?.hosts ?? []) {
        const value = String(host).replace(/^\./, "");
        if (value) seen.add(value);
      }
    }
  }
  return [...seen];
}

/**
 * A check's badge, with the probe's own words behind it when the check failed.
 *
 * The server probe can say why — an HTTP status, or the exception text
 * `net.request` kept for a connection that never happened. The page's probe is
 * an `<img>`: it learns only that the load failed, so its tooltip says exactly
 * that and does not pretend to know more.
 */
function CheckBadge(props: {
  id: string;
  variant: string;
  label: string;
  reason: string;
  /** Present when this badge can re-test its own side. */
  onTest?: () => void;
  busy?: boolean;
  testLabel?: string;
}): unknown {
  const badge = props.onTest ? (
    <button
      type="button"
      className="sdl-scraper-check sdl-scraper-test"
      disabled={props.busy}
      aria-busy={props.busy ? "true" : undefined}
      aria-label={props.testLabel ?? props.label}
      onClick={props.onTest}
    >
      <Badge variant={props.variant}>{props.label}</Badge>
    </button>
  ) : (
    <span className="sdl-scraper-check">
      <Badge variant={props.variant}>{props.label}</Badge>
    </span>
  );
  if (!props.reason) return badge;
  return (
    <OverlayTrigger overlay={<Tooltip id={props.id}>{props.reason}</Tooltip>}>
      {badge}
    </OverlayTrigger>
  );
}

const CHECK_WORD: Record<Check, string> = {
  checking: "sdl.settings.general.checking",
  reachable: "sdl.settings.scrapers.state.reachable",
  blocked: "sdl.settings.scrapers.state.blocked",
  unchecked: "sdl.settings.scrapers.state.unchecked",
};

const CHECK_VARIANT: Record<Check, string> = {
  checking: "info",
  reachable: "success",
  blocked: "danger",
  unchecked: "secondary",
};

const ROUTE_WORD: Record<Route, string> = {
  browser: "sdl.settings.scrapers.policy.browser",
  cache: "sdl.settings.scrapers.policy.server",
  unavailable: "sdl.settings.scrapers.policy.unavailable",
};

function mediaLine(
  kind: Kind,
  ruleId: string,
  media: ScraperMedia,
  kindEnabled: boolean,
  verdicts: Record<string, HostVerdict>,
  backend: BackendRecords,
  checking: boolean,
  route: ShotsRoute,
  checkingKeys: ReadonlySet<string>,
  onTestBrowser: (key: string, target: Target) => void,
  onTestBackend: (key: string, host: string) => void
): unknown {
  // Only shots have a browser policy; a trailer is always backend-cached.
  const shots = kind === "shots" ? (media as ScraperShots) : undefined;
  // A rule that can only be served from the cache has no route left when the
  // reader chose direct-only; the backend withholds its gallery, so the row
  // is off rather than naming a cache the reader refused.
  const closedByRoute = shots?.cache === "always" && route === "direct";
  if (!kindEnabled || closedByRoute) {
    return (
      <span className="sdl-scraper-line" key={kind}>
        <span className="sdl-scraper-cell sdl-scraper-kind">
          {t(`sdl.settings.scrapers.kind.${kind}`)}
        </span>
        <span className="sdl-scraper-cell">
          <Badge variant="secondary">
            {t("sdl.settings.scrapers.mediaScope.off")}
          </Badge>
        </span>
        {[0, 1, 2].map((cell) => (
          <span className="sdl-scraper-cell" key={cell}>
            <span className="sdl-scraper-none">—</span>
          </span>
        ))}
      </span>
    );
  }
  const auto = shots?.cache === "auto";
  const host = auto && shots?.sample ? hostnameOf(shots.sample) : "";
  const verdict = auto && host ? verdicts[host] : undefined;
  // The backend check keys by the declared host, not by the sample URL's
  // host; a still can live on a different subdomain than the rule lists.
  const sampleHost = shots?.sample ? hostnameOf(shots.sample) : "";
  const backendHost =
    (sampleHost && media.hosts.includes(sampleHost)
      ? sampleHost
      : (media.hosts[0] ?? "").replace(/^\./, "")) || "";
  const backendVerdict = backendHost ? backend[backendHost] : undefined;
  const browserKey = `${ruleId}:${kind}:browser`;
  const backendKey = `${ruleId}:${kind}:backend`;
  // A whole-chain run and this cell's own re-test both read as checking.
  const browserBusy = checking || checkingKeys.has(browserKey);
  const backendBusy = checking || checkingKeys.has(backendKey);
  const browserTarget =
    auto && host && shots?.sample ? { host, sample: shots.sample } : undefined;
  const testLabel = t("sdl.settings.general.connectionTest");
  // The reader's route is a layer over the rule: it can send every auto
  // gallery through the cache, or straight to the source, whatever the
  // browser check found. `always` still wins over both (the media cannot load
  // in the page at all).
  const cacheRoute = route === "cache" || route === "prefer-cache";
  const directRoute = auto && route === "direct";
  const chainRoute = routeOf({
    auto,
    cacheRoute,
    directRoute,
    verdict,
    backendVerdict,
  });
  const policy = t(ROUTE_WORD[chainRoute]);
  const browserCheck = checkState(browserBusy, verdict);
  const backendCheck = checkState(backendBusy, backendVerdict);
  const status = t(CHECK_WORD[browserCheck]);
  const variant = CHECK_VARIANT[browserCheck];
  const backendStatus = t(CHECK_WORD[backendCheck]);
  const backendVariant = CHECK_VARIANT[backendCheck];
  // Why a failure failed, as far as each probe can tell. The server keeps the
  // exception text; a status alone is still worth showing ("HTTP 403").
  const browserReason =
    verdict && !verdict.ok
      ? t("sdl.settings.scrapers.state.blockedBrowser")
      : "";
  const backendReason =
    backendVerdict && !backendVerdict.ok
      ? backendVerdict.detail?.trim() ||
        (backendVerdict.status ? `HTTP ${backendVerdict.status}` : "")
      : "";
  // The time is the whole point of storing the answer: a value from last week
  // must not read like one from a minute ago.
  const backendAge = backendVerdict?.at
    ? ageText(Date.now() - backendVerdict.at)
    : "";

  return (
    <span className="sdl-scraper-line" key={kind}>
      <span className="sdl-scraper-cell sdl-scraper-kind">
        {t(`sdl.settings.scrapers.kind.${kind}`)}
      </span>
      <span className="sdl-scraper-cell">
        <span className="sdl-scraper-policy">{policy}</span>
      </span>
      <span className="sdl-scraper-cell">
        {auto ? (
          <CheckBadge
            id={`sdl-scraper-browser-${ruleId}-${kind}`}
            variant={variant}
            label={status}
            reason={browserReason}
            busy={browserBusy}
            onTest={
              browserTarget
                ? () => onTestBrowser(browserKey, browserTarget)
                : undefined
            }
            testLabel={`${status} — ${testLabel}`}
          />
        ) : (
          <span className="sdl-scraper-none">—</span>
        )}
      </span>
      <span className="sdl-scraper-cell">
        {backendHost ? (
          <CheckBadge
            id={`sdl-scraper-backend-${ruleId}-${kind}`}
            variant={backendVariant}
            label={backendStatus}
            reason={backendReason}
            busy={backendBusy}
            onTest={() => onTestBackend(backendKey, backendHost)}
            testLabel={`${backendStatus} — ${testLabel}`}
          />
        ) : (
          <span className="sdl-scraper-none">—</span>
        )}
      </span>
      <span className="sdl-scraper-cell sdl-scraper-age">{backendAge}</span>
    </span>
  );
}

export function ScraperChainSection(): unknown {
  const [rules, setRules] = React.useState<ScraperRule[] | null>(null);
  // The probes live in the store, so the dialog's answers appear here too.
  const verdicts = useHostVerdicts((state) => state.hosts);
  const [backend, setBackend] = React.useState<BackendRecords>({});
  const [checking, setChecking] = React.useState(false);
  const [checkingKeys, setCheckingKeys] = React.useState<Set<string>>(
    new Set()
  );
  const [mediaScope, setMediaScope] = React.useState<Scope>("all");
  // Playback of the trailer the chain fetched: it starts on its own when its
  // slide comes up, and it is muted unless the reader turns that off.
  const [trailerPlay, setTrailerPlay] = React.useState({
    autoplay: true,
    muted: true,
  });
  const [shotsRoute, setShotsRoute] =
    React.useState<ShotsRoute>("prefer-direct");
  // The chain table starts folded and only lives for this page visit.
  const [chainOpen, setChainOpen] = React.useState(false);
  const toggleChain = (): void => {
    setChainOpen((open) => !open);
  };
  const listRef = React.useRef<HTMLDivElement | null>(null);
  const latest = React.useRef<ScraperRule[]>([]);
  latest.current = rules ?? [];
  const backendRef = React.useRef<BackendRecords>({});
  backendRef.current = backend;

  /** Merge one check's answers into the stored map and save them. */
  const applyBackend = React.useCallback(
    (checked: Record<string, BackendVerdict>, existing?: BackendRecords) => {
      const now = Date.now();
      const merged: BackendRecords = { ...(existing ?? backendRef.current) };
      for (const [host, verdict] of Object.entries(checked)) {
        merged[host] = {
          ok: verdict.ok,
          status: verdict.status,
          detail: verdict.detail,
          at: now,
        };
      }
      backendRef.current = merged;
      setBackend(merged);
      // A settings write is best effort: the page still shows the answer
      // this session when the store refuses it.
      void saveBackendRecords(merged).catch(() => undefined);
    },
    []
  );

  /** Saves the new chain; a failed write restores the list the reader saw. */
  const persist = React.useCallback(
    (next: ScraperRule[], previous: ScraperRule[]) => {
      setRules(next);
      const state = {
        order: next.map((rule) => rule.id),
        disabled: next.filter((rule) => !rule.enabled).map((rule) => rule.id),
      };
      void saveChain(state).catch(() => {
        setRules(previous);
        console.warn("[SDL] scraper chain not saved");
      });
    },
    []
  );
  const persistRef = React.useRef(persist);
  persistRef.current = persist;

  // The list arrives asynchronously; create the sorter when it first renders,
  // not on every reorder (Sortable already moved the node).
  const hasList = (rules?.length ?? 0) > 0;
  React.useEffect(() => {
    const host = listRef.current;
    if (!host) return;
    const sorter = Sortable.create(host, {
      handle: ".sdl-source-grip",
      animation: 150,
      ghostClass: "sdl-source-ghost",
      chosenClass: "sdl-source-chosen",
      onEnd(event) {
        const from = event.oldIndex;
        const to = event.newIndex;
        if (from === undefined || to === undefined || from === to) return;
        const previous = latest.current;
        persistRef.current(moveRule(previous, from, to), previous);
      },
    });
    return () => sorter.destroy();
  }, [hasList]);

  /**
   * Runs the two checks and stores the backend's answers.
   *
   * The mount passes only the hosts it has no answer for; the button passes
   * every host of the enabled media. An empty list skips the backend, so a
   * page visit with stored answers makes no network call.
   */
  const runChecks = React.useCallback(
    async (
      frontend: Target[],
      backendHosts: string[],
      existing: BackendRecords
    ) => {
      setChecking(true);
      const backendJob = backendHosts.length
        ? scraperCheck(backendHosts).catch(() => null)
        : Promise.resolve(null);
      const [, checked] = await Promise.all([
        Promise.all(
          frontend.map((target) => testHost(target.host, target.sample))
        ),
        backendJob,
      ]);
      if (checked) applyBackend(checked, existing);
      setChecking(false);
    },
    [applyBackend]
  );

  const markChecking = (key: string, on: boolean): void => {
    setCheckingKeys((current) => {
      const next = new Set(current);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  /** Re-test one rule's browser-side media, without touching the rest. */
  const testOneBrowser = async (key: string, target: Target): Promise<void> => {
    markChecking(key, true);
    try {
      await testHost(target.host, target.sample);
    } finally {
      markChecking(key, false);
    }
  };

  /** Re-test one host from the Stash host, without touching the rest. */
  const testOneBackend = async (key: string, host: string): Promise<void> => {
    markChecking(key, true);
    try {
      const checked = await scraperCheck([host]).catch(() => null);
      if (checked) applyBackend(checked);
    } finally {
      markChecking(key, false);
    }
  };

  React.useEffect(() => {
    let live = true;
    Promise.all([
      scraperRules(),
      readBackendRecords(),
      readPluginSettings().catch(() => ({}) as Record<string, unknown>),
    ])
      .then(([list, stored, settings]) => {
        if (!live) return;
        setRules(list);
        setBackend(stored);
        const scope = mediaScopeOf(settings);
        setMediaScope(scope);
        setShotsRoute(shotsRouteOf(settings));
        setTrailerPlay({
          autoplay: settingBool(settings, "trailerAutoplay"),
          muted: settingBool(settings, "trailerMuted"),
        });
        // Off: no probes and no HEADs for a feature that will not be used.
        if (!list.length || scope === "off") return;
        // The browser answers live for this tab; the backend is asked once
        // per host and kept until the reader presses the button.
        const frontend =
          scope === "shots" || scope === "all"
            ? targetsFor(list).filter((target) => !hostVerdict(target.host))
            : [];
        const backendHosts = declaredHosts(list, scope).filter(
          (host) => !stored[host]
        );
        if (!frontend.length && !backendHosts.length) return;
        void runChecks(frontend, backendHosts, stored);
      })
      .catch(() => {
        if (live) setRules([]);
      });
    return () => {
      live = false;
    };
  }, [runChecks]);

  return (
    <SettingSection
      heading={t("sdl.settings.section.scrapers")}
      sub={t("sdl.settings.section.scrapers.hint")}
    >
      {/* The scope: off means no scraper request at all, and no probes in
          this section; shots/trailers only keep one side. */}
      <Setting
        heading={t("sdl.settings.scrapers.mediaScope")}
        sub={t("sdl.settings.scrapers.mediaScope.hint")}
      >
        {rules === null ? null : (
          <FormControl
            id="sdl-scraper-media-scope"
            className="input-control"
            as="select"
            value={mediaScope}
            onChange={(event: Event) => {
              const next = (event.target as HTMLSelectElement).value as Scope;
              const previous = mediaScope;
              setMediaScope(next);
              void writePluginSetting("mediaScope", next).catch(() => {
                setMediaScope(previous);
                console.warn("[SDL] media scope not saved");
              });
            }}
          >
            <option value="all">
              {t("sdl.settings.scrapers.mediaScope.all")}
            </option>
            <option value="shots">
              {t("sdl.settings.scrapers.mediaScope.shots")}
            </option>
            <option value="trailers">
              {t("sdl.settings.scrapers.mediaScope.trailers")}
            </option>
            <option value="off">
              {t("sdl.settings.scrapers.mediaScope.off")}
            </option>
          </FormControl>
        )}
      </Setting>
      <Setting
        heading={t("sdl.settings.scrapers.route")}
        sub={t("sdl.settings.scrapers.route.hint")}
      >
        {rules === null ? null : (
          <FormControl
            id="sdl-scraper-shots-route"
            className="input-control"
            as="select"
            value={shotsRoute}
            disabled={mediaScope === "off" || mediaScope === "trailers"}
            onChange={(event: Event) => {
              const next = (event.target as HTMLSelectElement)
                .value as ShotsRoute;
              const previous = shotsRoute;
              setShotsRoute(next);
              void writePluginSetting("shotsRoute", next).catch(() => {
                setShotsRoute(previous);
                console.warn("[SDL] shots route not saved");
              });
            }}
          >
            <option value="prefer-direct">
              {t("sdl.settings.scrapers.route.preferDirect")}
            </option>
            <option value="prefer-cache">
              {t("sdl.settings.scrapers.route.preferCache")}
            </option>
            <option value="direct">
              {t("sdl.settings.scrapers.route.direct")}
            </option>
            <option value="cache">
              {t("sdl.settings.scrapers.route.cache")}
            </option>
          </FormControl>
        )}
      </Setting>
      {/* The test row is also the chain's accordion header: clicking it folds
          the table away, the button checks it, and the caret after the button
          names the folded state. */}
      <div className="setting sdl-scraper-fold-row" onClick={toggleChain}>
        <div>
          <h3>{t("sdl.settings.general.connectionTest")}</h3>
          <div className="sub-heading">
            {t("sdl.settings.scrapers.test.hint")}
          </div>
        </div>
        <div
          className="sdl-scraper-fold-controls"
          onClick={(event: { stopPropagation(): void }) =>
            event.stopPropagation()
          }
        >
          <Button
            variant="secondary"
            disabled={
              checking ||
              checkingKeys.size > 0 ||
              !rules?.length ||
              mediaScope === "off"
            }
            onClick={() => {
              const current = rules ?? [];
              const frontend =
                mediaScope === "shots" || mediaScope === "all"
                  ? targetsFor(current)
                  : [];
              void runChecks(
                frontend,
                declaredHosts(current, mediaScope),
                backend
              );
            }}
          >
            {checking
              ? t("sdl.settings.general.checking")
              : t("sdl.settings.general.connectionTest")}
          </Button>
          <Button
            className="minimal sdl-scraper-caret"
            aria-expanded={chainOpen}
            aria-controls="sdl-scraper-chain"
            aria-label={t("sdl.settings.general.connectionTest")}
            onClick={toggleChain}
          >
            <Icon icon={chainOpen ? faChevronUp : faChevronDown} />
          </Button>
        </div>
      </div>
      <Collapse in={chainOpen}>
        <div id="sdl-scraper-chain">
          {rules === null ? null : rules.length === 0 ? (
            <p className="sdl-source-empty">
              {t("sdl.settings.scrapers.test.empty")}
            </p>
          ) : (
            <div className="sdl-scraper-block">
              <div className="sdl-scraper-head">
                <span className="sdl-scraper-head-rule">
                  {t("sdl.settings.scrapers.column.rule")}
                </span>
                <span className="sdl-scraper-head-right">
                  <span className="sdl-scraper-head-grid">
                    <span>{t("sdl.settings.scrapers.column.media")}</span>
                    <span>{t("sdl.settings.scrapers.column.policy")}</span>
                    <span>{t("sdl.settings.scrapers.policy.browser")}</span>
                    <span>{t("sdl.settings.scrapers.policy.server")}</span>
                    <span>{t("sdl.settings.scrapers.column.checked")}</span>
                  </span>
                  <span
                    className="sdl-scraper-head-toggle"
                    aria-hidden="true"
                  />
                </span>
              </div>
              <div className="sdl-source-list" ref={listRef}>
                {rules.map((rule) => (
                  <div
                    className={
                      "sdl-source-row sdl-scraper-row" +
                      (rule.enabled ? "" : " is-off")
                    }
                    key={rule.id}
                  >
                    {/* The same grip as the source order list; SortableJS drags
                    the row and the new order is saved. */}
                    <span className="sdl-source-grip" aria-hidden="true">
                      ⠿
                    </span>
                    <span className="sdl-source-who">
                      <span className="sdl-source-name">{rule.name}</span>
                    </span>
                    <span className="sdl-scraper-media">
                      {KINDS.map((kind) =>
                        rule[kind]
                          ? mediaLine(
                              kind,
                              rule.id,
                              rule[kind],
                              kindOn(mediaScope, kind),
                              verdicts,
                              backend,
                              checking,
                              shotsRoute,
                              checkingKeys,
                              (key, target) => {
                                void testOneBrowser(key, target);
                              },
                              (key, host) => {
                                void testOneBackend(key, host);
                              }
                            )
                          : null
                      )}
                    </span>
                    <span className="sdl-scraper-toggle">
                      <FormSwitch
                        id={`sdl-scraper-${rule.id}`}
                        checked={rule.enabled}
                        onChange={() => {
                          const previous = latest.current;
                          const next = previous.map((entry) =>
                            entry.id === rule.id
                              ? { ...entry, enabled: !entry.enabled }
                              : entry
                          );
                          persist(next, previous);
                        }}
                      />
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Collapse>
      {/* How the trailer the chain fetched behaves in the scene dialog. These
          sit last because they are about playback, not about fetching. */}
      <Setting
        heading={t("sdl.settings.scrapers.playback.autoplay")}
        sub={t("sdl.settings.scrapers.playback.autoplay.hint")}
      >
        <FormSwitch
          id="sdl-trailer-autoplay"
          checked={trailerPlay.autoplay}
          onChange={() => {
            const previous = trailerPlay;
            const next = { ...previous, autoplay: !previous.autoplay };
            setTrailerPlay(next);
            void writePluginSetting("trailerAutoplay", next.autoplay).catch(
              () => {
                setTrailerPlay(previous);
                console.warn("[SDL] trailer autoplay not saved");
              }
            );
          }}
        />
      </Setting>
      <Setting
        heading={t("sdl.settings.scrapers.playback.muted")}
        sub={t("sdl.settings.scrapers.playback.muted.hint")}
      >
        <FormSwitch
          id="sdl-trailer-muted"
          checked={trailerPlay.muted}
          onChange={() => {
            const previous = trailerPlay;
            const next = { ...previous, muted: !previous.muted };
            setTrailerPlay(next);
            void writePluginSetting("trailerMuted", next.muted).catch(() => {
              setTrailerPlay(previous);
              console.warn("[SDL] trailer mute not saved");
            });
          }}
        />
      </Setting>
    </SettingSection>
  );
}
