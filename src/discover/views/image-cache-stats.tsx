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
import { Button, Spinner } from "@/native/stash";
import { React } from "@/ui/react";
import { SettingSection } from "../ui/setting-section";
import { countText, sizeText, Stat } from "../ui/stat-tile";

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

  if (!stats) {
    return (
      <SettingSection
        heading={t("dp.images.heading")}
        sub={t("dp.images.hint")}
      >
        <div className="sdr-stats-empty">
          {loading ? (
            <Spinner animation="border" size="sm" />
          ) : (
            t("dp.images.unavailable")
          )}
        </div>
      </SettingSection>
    );
  }

  const used = Math.min(
    100,
    Math.round((stats.bytes / Math.max(1, stats.budget_bytes)) * 100)
  );

  return (
    <SettingSection heading={t("dp.images.heading")} sub={t("dp.images.hint")}>
      <div className="sdr-stats">
        <div className="sdr-stats-head">
          <div className="sdr-stats-grid">
            <Stat label={t("dp.images.files")} value={countText(stats.files)} />
            <Stat
              label={t("dp.images.size")}
              value={`${sizeText(stats.bytes)} / ${sizeText(stats.budget_bytes)}`}
            />
            <Stat
              label={t("dp.images.fetchedDay")}
              value={`${countText(stats.fetched_day)} · ${sizeText(stats.fetched_bytes_day)}`}
            />
            <Stat
              label={t("dp.images.accessedDay")}
              value={countText(stats.accessed_day)}
            />
            <Stat
              label={t("dp.images.missing")}
              value={countText(stats.missing)}
            />
            <Stat
              label={t("dp.images.failed")}
              value={countText(stats.failed)}
            />
            <Stat
              label={t("dp.images.avgSize")}
              value={sizeText(stats.avg_bytes)}
            />
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={refresh}
            disabled={loading}
          >
            {t("dp.images.refresh")}
          </Button>
        </div>

        {stats.files === 0 && stats.failed === 0 ? (
          <div className="sdr-stats-empty">{t("dp.images.empty")}</div>
        ) : (
          <div className="sdr-stats-block">
            <h3>{t("dp.images.usage")}</h3>
            <div className="sdr-cache-bar">
              <span style={{ width: `${used}%` }} />
            </div>
            <div className="sdr-stats-hours">
              <span>{used}%</span>
              <span>
                {stats.oldest_access
                  ? t("dp.images.oldest", {
                      at: new Intl.DateTimeFormat(undefined, {
                        month: "numeric",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      }).format(new Date(stats.oldest_access)),
                    })
                  : ""}
              </span>
            </div>
          </div>
        )}
      </div>
    </SettingSection>
  );
}
