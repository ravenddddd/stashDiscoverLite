/**
 * The media line and its check badges: one rule's shots/trailer row.
 *
 * Kept apart from the chain section it draws into, so the row can be read on
 * its own: the route decision, the browser probe, the backend probe and the
 * age of the backend's answer are all local to this line.
 */
import type { ScraperMedia, ScraperShots } from "@/api/scrapers";
import type { BackendRecords } from "@/config/scraper-backend";
import { ageText } from "@/lib/relative-time";
import { t } from "@/lib/i18n";
import { Badge, OverlayTrigger, Tooltip } from "@/native/stash";
import { hostnameOf, type HostVerdict } from "@/stores/scraper-network";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";
import { checkState, routeOf, type Check, type Route } from "./state";
import type { Kind, ShotsRoute, Target } from "./model";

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

export function mediaLine(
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
        <span className="sdl-scraper-cell sdl-scraper-kind text-muted">
          {t(`sdl.settings.scrapers.kind.${kind}`)}
        </span>
        <span className="sdl-scraper-cell">
          <span className="sdl-scraper-policy text-muted">
            {t("sdl.settings.scrapers.mediaScope.off")}
          </span>
        </span>
        {[0, 1, 2].map((cell) => (
          <span className="sdl-scraper-cell" key={cell}>
            <span className="sdl-scraper-none text-muted">—</span>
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
      <span className="sdl-scraper-cell sdl-scraper-kind text-muted">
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
          <span className="sdl-scraper-none text-muted">—</span>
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
          <span className="sdl-scraper-none text-muted">—</span>
        )}
      </span>
      <span className="sdl-scraper-cell sdl-scraper-age text-muted">
        {backendAge}
      </span>
    </span>
  );
}
