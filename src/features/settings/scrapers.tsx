// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The media-scraper chain: the rules in order, their media, and whether this
 * browser can reach each auto host.
 *
 * The check is deliberately coarse — one answer per host, reused for a day —
 * because the question is "can this browser see DMM at all", not "is this one
 * gallery complete". The modal applies the same verdict when it decides
 * between a source URL and the backend's cache, so the section and the dialog
 * describe one chain.
 */
import {
  scraperRules,
  type ScraperMedia,
  type ScraperRule,
} from "@/api/scrapers";
import { t } from "@/lib/i18n";
import {
  freshHostVerdicts,
  hostOf,
  hostVerdict,
  testHost,
  type HostVerdict,
  type MediaKind,
} from "@/lib/scraper-network";
import { Badge, Button } from "@/native/stash";
import { React } from "@/ui/react";
import { Setting, SettingSection } from "./setting-section";

const KINDS = ["shots", "trailer"] as const;
type Kind = (typeof KINDS)[number];

interface Target {
  host: string;
  sample: string;
  kind: MediaKind;
}

/** The auto hosts the browser must reach, one entry per host. */
function targetsFor(rules: ScraperRule[]): Target[] {
  const seen = new Map<string, Target>();
  for (const rule of rules) {
    for (const kind of KINDS) {
      const media = rule[kind];
      if (media?.cache !== "auto") continue;
      const host =
        (media.sample ? hostOf(media.sample) : "") ||
        (media.hosts[0] ?? "").replace(/^\./, "");
      if (!host || seen.has(host)) continue;
      seen.set(host, {
        host,
        sample: media.sample,
        kind: kind === "trailer" ? "video" : "image",
      });
    }
  }
  return [...seen.values()];
}

function mediaLine(
  kind: Kind,
  media: ScraperMedia,
  verdicts: Record<string, HostVerdict>,
  checking: boolean
): unknown {
  const auto = media.cache === "auto";
  const host =
    (media.sample ? hostOf(media.sample) : "") ||
    (media.hosts[0] ?? "").replace(/^\./, "");
  const verdict = auto && host ? verdicts[host] : undefined;
  // An auto host that failed is served by the backend, so the row states the
  // chain that actually runs.
  const server = !auto || (verdict !== undefined && !verdict.ok);
  const policy = t(
    server ? "dp.settings.scraper.server" : "dp.settings.scraper.browser"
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

  return (
    <span className="sdr-scraper-line" key={kind}>
      <span className="sdr-scraper-kind">
        {t(`dp.settings.scraper.${kind}`)}
      </span>
      <Badge variant="light">{policy}</Badge>
      {auto ? <Badge variant={variant}>{status}</Badge> : null}
      <span className="sdr-scraper-hosts">{media.hosts.join(" · ")}</span>
    </span>
  );
}

export function ScraperChainSection(): unknown {
  const [rules, setRules] = React.useState<ScraperRule[] | null>(null);
  const [verdicts, setVerdicts] = React.useState<Record<string, HostVerdict>>(
    {}
  );
  const [checking, setChecking] = React.useState(false);

  const run = React.useCallback(async (targets: Target[]) => {
    if (!targets.length) return;
    setChecking(true);
    await Promise.all(
      targets.map((target) => testHost(target.host, target.sample, target.kind))
    );
    setVerdicts(freshHostVerdicts());
    setChecking(false);
  }, []);

  React.useEffect(() => {
    let live = true;
    scraperRules()
      .then((list) => {
        if (!live) return;
        setRules(list);
        setVerdicts(freshHostVerdicts());
        // The one-time check: only when an auto host has no fresh answer.
        const targets = targetsFor(list);
        if (targets.some((target) => !hostVerdict(target.host))) {
          void run(targets);
        }
      })
      .catch(() => {
        if (live) setRules([]);
      });
    return () => {
      live = false;
    };
  }, [run]);

  return (
    <SettingSection
      heading={t("dp.settings.scrapers")}
      sub={t("dp.settings.scrapersHint")}
    >
      {rules === null ? null : rules.length === 0 ? (
        <p className="sdr-source-empty">{t("dp.settings.scraper.empty")}</p>
      ) : (
        <div className="sdr-source-list">
          {rules.map((rule, index) => (
            <div
              className="sdr-source-row sdr-scraper-row"
              key={rule.id || index}
            >
              <span className="sdr-source-who">
                <span className="sdr-source-name">
                  {index + 1}. {rule.name}
                </span>
                <span className="sdr-source-endpoint">{rule.id}</span>
              </span>
              <span className="sdr-scraper-media">
                {KINDS.map((kind) =>
                  rule[kind]
                    ? mediaLine(kind, rule[kind], verdicts, checking)
                    : null
                )}
              </span>
            </div>
          ))}
        </div>
      )}
      <Setting
        heading={t("dp.settings.scraper.testButton")}
        sub={t("dp.settings.scraper.testHint")}
      >
        <Button
          variant="secondary"
          disabled={checking || !rules?.length}
          onClick={() => {
            void run(targetsFor(rules ?? []));
          }}
        >
          {checking
            ? t("dp.settings.scraper.checking")
            : t("dp.settings.scraper.testButton")}
        </Button>
      </Setting>
    </SettingSection>
  );
}
