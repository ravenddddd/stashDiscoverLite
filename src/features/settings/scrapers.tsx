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
  type ScraperMedia,
  type ScraperRule,
  type ScraperShots,
} from "@/api/scrapers";
import {
  readPluginSettings,
  writePluginSetting,
} from "@/config/plugin-settings";
import {
  readBackendRecords,
  saveBackendRecords,
  type BackendRecords,
} from "@/config/scraper-backend";
import { moveRule, saveChain } from "@/config/scraper-chain";
import { ageText } from "@/lib/age";
import { t } from "@/lib/i18n";
import {
  freshHostVerdicts,
  hostOf,
  hostVerdict,
  testHost,
  type HostVerdict,
} from "@/lib/scraper-network";
import { Badge, Button, FormControl, FormSwitch } from "@/native/stash";
import { React } from "@/ui/react";
import Sortable from "sortablejs";
import { Setting, SettingSection } from "./setting-section";

const KINDS = ["shots", "trailer"] as const;
type Kind = (typeof KINDS)[number];
const SCOPES = ["all", "shots", "trailers", "off"] as const;
type Scope = (typeof SCOPES)[number];
const ROUTES = ["prefer-direct", "prefer-cache", "direct", "cache"] as const;
type ShotsRoute = (typeof ROUTES)[number];

function mediaScopeOf(settings: Record<string, unknown>): Scope {
  const value = String(settings.mediaScope ?? "all")
    .trim()
    .toLowerCase();
  return (SCOPES as readonly string[]).includes(value)
    ? (value as Scope)
    : "all";
}

function shotsRouteOf(settings: Record<string, unknown>): ShotsRoute {
  const value = String(settings.shotsRoute ?? "prefer-direct")
    .trim()
    .toLowerCase();
  return (ROUTES as readonly string[]).includes(value)
    ? (value as ShotsRoute)
    : "prefer-direct";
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
    const host = hostOf(media.sample);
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

function mediaLine(
  kind: Kind,
  media: ScraperMedia,
  kindEnabled: boolean,
  verdicts: Record<string, HostVerdict>,
  backend: BackendRecords,
  checking: boolean
): unknown {
  if (!kindEnabled) {
    return (
      <span className="sdr-scraper-line" key={kind}>
        <span className="sdr-scraper-cell sdr-scraper-kind">
          {t(`dp.settings.scraper.${kind}`)}
        </span>
        <span className="sdr-scraper-cell">
          <Badge variant="secondary">{t("dp.settings.scraper.mediaOff")}</Badge>
        </span>
        {[0, 1, 2].map((cell) => (
          <span className="sdr-scraper-cell" key={cell}>
            <span className="sdr-scraper-none">—</span>
          </span>
        ))}
      </span>
    );
  }
  // Only shots have a browser policy; a trailer is always backend-cached.
  const shots = kind === "shots" ? (media as ScraperShots) : undefined;
  const auto = shots?.cache === "auto";
  const host = auto && shots?.sample ? hostOf(shots.sample) : "";
  const verdict = auto && host ? verdicts[host] : undefined;
  // The backend check keys by the declared host, not by the sample URL's
  // host; a still can live on a different subdomain than the rule lists.
  const sampleHost = shots?.sample ? hostOf(shots.sample) : "";
  const backendHost =
    (sampleHost && media.hosts.includes(sampleHost)
      ? sampleHost
      : (media.hosts[0] ?? "").replace(/^\./, "")) || "";
  const backendVerdict = backendHost ? backend[backendHost] : undefined;
  // An auto host that failed is served by the backend, so the row states the
  // chain that actually runs. When that route is known blocked too, neither
  // side can load the media; the row says so rather than promising the cache.
  const server = !auto || (verdict !== undefined && !verdict.ok);
  const unavailable =
    server && backendVerdict !== undefined && !backendVerdict.ok;
  const policy = t(
    unavailable
      ? "dp.settings.scraper.unavailable"
      : server
        ? "dp.settings.scraper.server"
        : "dp.settings.scraper.browser"
  );
  const status = verdict
    ? t(
        verdict.ok
          ? "dp.settings.scraper.reachable"
          : "dp.settings.scraper.blocked"
      )
    : checking
      ? t("dp.settings.scraper.checking")
      : t("dp.settings.scraper.unchecked");
  const variant =
    auto && verdict ? (verdict.ok ? "success" : "danger") : "secondary";
  const backendStatus = backendVerdict
    ? t(
        backendVerdict.ok
          ? "dp.settings.scraper.reachable"
          : "dp.settings.scraper.blocked"
      )
    : checking
      ? t("dp.settings.scraper.checking")
      : t("dp.settings.scraper.unchecked");
  const backendVariant = backendVerdict
    ? backendVerdict.ok
      ? "success"
      : "danger"
    : "secondary";
  // The time is the whole point of storing the answer: a value from last week
  // must not read like one from a minute ago.
  const backendAge = backendVerdict?.at
    ? ageText(Date.now() - backendVerdict.at)
    : "";

  return (
    <span className="sdr-scraper-line" key={kind}>
      <span className="sdr-scraper-cell sdr-scraper-kind">
        {t(`dp.settings.scraper.${kind}`)}
      </span>
      <span className="sdr-scraper-cell">
        <Badge variant={unavailable ? "secondary" : "info"}>{policy}</Badge>
      </span>
      <span className="sdr-scraper-cell">
        {auto ? (
          <Badge variant={variant}>{status}</Badge>
        ) : (
          <span className="sdr-scraper-none">—</span>
        )}
      </span>
      <span className="sdr-scraper-cell">
        {backendHost ? (
          <Badge variant={backendVariant}>{backendStatus}</Badge>
        ) : (
          <span className="sdr-scraper-none">—</span>
        )}
      </span>
      <span className="sdr-scraper-cell sdr-scraper-age">{backendAge}</span>
    </span>
  );
}

export function ScraperChainSection(): unknown {
  const [rules, setRules] = React.useState<ScraperRule[] | null>(null);
  const [verdicts, setVerdicts] = React.useState<Record<string, HostVerdict>>(
    {}
  );
  const [backend, setBackend] = React.useState<BackendRecords>({});
  const [checking, setChecking] = React.useState(false);
  const [mediaScope, setMediaScope] = React.useState<Scope>("all");
  const [shotsRoute, setShotsRoute] =
    React.useState<ShotsRoute>("prefer-direct");
  const listRef = React.useRef<HTMLDivElement | null>(null);
  const latest = React.useRef<ScraperRule[]>([]);
  latest.current = rules ?? [];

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
        console.warn("[SDR] scraper chain not saved");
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
      handle: ".sdr-source-grip",
      animation: 150,
      ghostClass: "sdr-source-ghost",
      chosenClass: "sdr-source-chosen",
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
      setVerdicts(freshHostVerdicts());
      if (checked) {
        const now = Date.now();
        const merged: BackendRecords = { ...existing };
        for (const [host, verdict] of Object.entries(checked)) {
          merged[host] = { ok: verdict.ok, status: verdict.status, at: now };
        }
        setBackend(merged);
        // A settings write is best effort: the page still shows the answer
        // this session when the store refuses it.
        void saveBackendRecords(merged).catch(() => undefined);
      }
      setChecking(false);
    },
    []
  );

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
        setVerdicts(freshHostVerdicts());
        setBackend(stored);
        const scope = mediaScopeOf(settings);
        setMediaScope(scope);
        setShotsRoute(shotsRouteOf(settings));
        // Off: no probes and no HEADs for a feature that will not be used.
        if (!list.length || scope === "off") return;
        // The browser answer is reused for a day; the backend is asked once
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
      heading={t("dp.settings.scrapers")}
      sub={t("dp.settings.scrapersHint")}
    >
      {/* The scope: off means no scraper request at all, and no probes in
          this section; shots/trailers only keep one side. */}
      <Setting
        heading={t("dp.settings.scraper.mediaScope")}
        sub={t("dp.settings.scraper.mediaScopeHint")}
      >
        {rules === null ? null : (
          <FormControl
            id="sdr-scraper-media-scope"
            className="input-control"
            as="select"
            value={mediaScope}
            onChange={(event: Event) => {
              const next = (event.target as HTMLSelectElement).value as Scope;
              const previous = mediaScope;
              setMediaScope(next);
              void writePluginSetting("mediaScope", next).catch(() => {
                setMediaScope(previous);
                console.warn("[SDR] media scope not saved");
              });
            }}
          >
            <option value="all">{t("dp.settings.scraper.mediaAll")}</option>
            <option value="shots">{t("dp.settings.scraper.mediaShots")}</option>
            <option value="trailers">
              {t("dp.settings.scraper.mediaTrailers")}
            </option>
            <option value="off">{t("dp.settings.scraper.mediaOff")}</option>
          </FormControl>
        )}
      </Setting>
      <Setting
        heading={t("dp.settings.scraper.route")}
        sub={t("dp.settings.scraper.routeHint")}
      >
        {rules === null ? null : (
          <FormControl
            id="sdr-scraper-shots-route"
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
                console.warn("[SDR] shots route not saved");
              });
            }}
          >
            <option value="prefer-direct">
              {t("dp.settings.scraper.routePreferDirect")}
            </option>
            <option value="prefer-cache">
              {t("dp.settings.scraper.routePreferCache")}
            </option>
            <option value="direct">
              {t("dp.settings.scraper.routeDirect")}
            </option>
            <option value="cache">{t("dp.settings.scraper.routeCache")}</option>
          </FormControl>
        )}
      </Setting>
      {/* The test owns the list below it: the button checks the chain, the
          header names the columns, and the rows are the answer. */}
      <Setting
        heading={t("dp.settings.scraper.testButton")}
        sub={t("dp.settings.scraper.testHint")}
      >
        <Button
          variant="secondary"
          disabled={checking || !rules?.length || mediaScope === "off"}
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
            ? t("dp.settings.scraper.checking")
            : t("dp.settings.scraper.testButton")}
        </Button>
      </Setting>
      {rules === null ? null : rules.length === 0 ? (
        <p className="sdr-source-empty">{t("dp.settings.scraper.empty")}</p>
      ) : (
        <div className="sdr-scraper-block">
          <div className="sdr-scraper-head">
            <span className="sdr-scraper-head-rule">
              {t("dp.settings.scraper.rule")}
            </span>
            <span className="sdr-scraper-head-right">
              <span className="sdr-scraper-head-grid">
                <span>{t("dp.settings.scraper.media")}</span>
                <span>{t("dp.settings.scraper.policy")}</span>
                <span>{t("dp.settings.scraper.frontend")}</span>
                <span>{t("dp.settings.scraper.backend")}</span>
                <span>{t("dp.settings.scraper.checked")}</span>
              </span>
              <span className="sdr-scraper-head-toggle" aria-hidden="true" />
            </span>
          </div>
          <div className="sdr-source-list" ref={listRef}>
            {rules.map((rule) => (
              <div
                className={
                  "sdr-source-row sdr-scraper-row" +
                  (rule.enabled ? "" : " is-off")
                }
                key={rule.id}
              >
                {/* The same grip as the source order list; SortableJS drags
                    the row and the new order is saved. */}
                <span
                  className="sdr-source-grip"
                  title={t("dp.settings.scraper.drag")}
                  aria-hidden="true"
                >
                  ⠿
                </span>
                <span className="sdr-source-who">
                  <span className="sdr-source-name">{rule.name}</span>
                </span>
                <span className="sdr-scraper-media">
                  {KINDS.map((kind) =>
                    rule[kind]
                      ? mediaLine(
                          kind,
                          rule[kind],
                          kindOn(mediaScope, kind),
                          verdicts,
                          backend,
                          checking
                        )
                      : null
                  )}
                </span>
                <span className="sdr-scraper-toggle">
                  <FormSwitch
                    id={`sdr-scraper-${rule.id}`}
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
    </SettingSection>
  );
}
