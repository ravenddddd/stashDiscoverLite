// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The image cache, as the settings page draws it: what is stored, against
 * which budget, what arrived and what was served in the last day, and how much
 * the catalogue still wants (the prefetch backlog).
 *
 * `stats.images` is a ledger read — opening the page downloads nothing. The
 * budget comes from the same `imageCacheMb` setting the trim uses, so the
 * usage figure and the eviction rule can never disagree.
 */
import { readImageStats, type ImageStats } from "@/api/stats";
import { readPluginSettings } from "@/config/plugin-settings";
import { t } from "@/lib/i18n";
import { ProgressBar } from "@/native/stash";
import { React } from "@/ui/react";
import { SettingSection } from "../ui/setting-section";
import {
  countText,
  dateText,
  Metric,
  Metrics,
  sizeText,
  StatsRefresh,
} from "../ui/stat-tile";

/** The `imageCacheMb` setting, clamped the way `store/images.py` clamps it. */
function budgetFrom(settings: Record<string, unknown>): number {
  const parsed = Number.parseInt(String(settings.imageCacheMb ?? ""), 10);
  return Number.isFinite(parsed) && parsed >= 16 ? parsed : 512;
}

export function ImageCacheSection(): unknown {
  const [stats, setStats] = React.useState<ImageStats | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [tick, setTick] = React.useState(0);

  React.useEffect(() => {
    let live = true;
    setLoading(true);
    readPluginSettings()
      .then((settings) => budgetFrom(settings))
      .catch(() => 512)
      .then((budget) => readImageStats(budget))
      .then((value) => {
        if (live) setStats(value);
      })
      .catch(() => {
        if (live) setStats(null);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [tick]);

  const refresh = (): void => setTick((value) => value + 1);
  const heading = t("dp.images.heading");
  const refreshControl = (
    <StatsRefresh
      label={t("dp.images.refresh")}
      disabled={loading}
      onClick={refresh}
    />
  );

  if (!stats) {
    return (
      <SettingSection heading={heading} action={refreshControl}>
        <div className="sdr-stats-empty">
          <span className="sdr-stats-none">
            {loading ? "…" : t("dp.images.unavailable")}
          </span>
        </div>
      </SettingSection>
    );
  }

  const percent = Math.min(
    100,
    Math.round((stats.bytes / Math.max(1, stats.budget_bytes)) * 100)
  );
  const remaining = Math.max(0, stats.budget_bytes - stats.bytes);

  return (
    <SettingSection heading={heading} action={refreshControl}>
      <div className="setting">
        <Metrics>
          <Metric label={t("dp.images.files")} value={countText(stats.files)} />
          <Metric
            label={t("dp.images.missing")}
            value={countText(stats.missing)}
          />
          <Metric
            label={t("dp.images.failed")}
            value={countText(stats.failed)}
          />
          <Metric
            label={t("dp.images.avgSize")}
            value={sizeText(stats.avg_bytes)}
          />
          <Metric
            label={t("dp.images.fetchedCount")}
            value={countText(stats.fetched_day)}
          />
          <Metric
            label={t("dp.images.fetchedSize")}
            value={sizeText(stats.fetched_bytes_day)}
          />
          <Metric
            label={t("dp.images.accessedDay")}
            value={countText(stats.accessed_day)}
          />
          <Metric
            label={t("dp.images.oldestLabel")}
            value={dateText(stats.oldest_access)}
          />
        </Metrics>
      </div>

      <div className="setting">
        <div>
          <h3>{t("dp.images.usage")}</h3>
          <div className="sub-heading">
            {t("dp.images.used")} {sizeText(stats.bytes)} /{" "}
            {t("dp.images.budget")} {sizeText(stats.budget_bytes)}
          </div>
        </div>
        <div className="sdr-cache-usage">
          <ProgressBar now={percent} />
          <div className="sdr-cache-remaining">
            {percent}% · {t("dp.images.remaining")} {sizeText(remaining)}
          </div>
        </div>
      </div>
    </SettingSection>
  );
}
