// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The image cache, as the settings page draws it: what is stored, against
 * which budget, what arrived and what was served in the last day, and how much
 * the catalogue still wants (the prefetch backlog).
 *
 * `stats.images` is a ledger read — opening the page downloads nothing. The
 * budget is also edited here: it comes from the same `imageCacheMb` setting
 * the trim uses, so the usage figure, the eviction rule and the field the
 * reader types into can never disagree.
 */
import { clearDatabase } from "@/api/maintenance";
import { pluginErrorMessage } from "@/api/plugin-op";
import { readImageStats, type ImageStats } from "@/api/stats";
import {
  readPluginSettings,
  writePluginSetting,
} from "@/config/plugin-settings";
import {
  settingBool,
  settingNumber,
  settingNumberValue,
} from "@/config/settings-registry";
import { t } from "@/lib/i18n";
import { setImageCacheEnabled } from "@/lib/image-cache";
import { LoadingIndicator } from "@/native/components/Shared/LoadingIndicator";
import { Button, FormSwitch, ProgressBar } from "@/native/stash";
import { React } from "@/ui/react";
import { toast } from "@/ui/toast";
import { ConfirmDialog } from "@/ui/confirm-dialog";
import { Setting } from "../fields/setting-section";
import { NumberInput } from "../fields/number-input";
import {
  countText,
  dateText,
  Metric,
  Metrics,
  sizeText,
} from "../fields/stat-tile";

/** The `imageCacheMb` setting, clamped the way `store/images.py` clamps it. */
function budgetFrom(settings: Record<string, unknown>): number {
  return settingNumber(settings, "imageCacheMb");
}

export function ImageCacheBody(props: {
  /** The card's refresh clock; a new value re-reads the ledger. */
  tick: number;
  refresh(): void;
}): unknown {
  const [stats, setStats] = React.useState<ImageStats | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [budgetMb, setBudgetMb] = React.useState<number | null>(null);
  const [note, setNote] = React.useState("");
  const [clearing, setClearing] = React.useState(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  /** The `imageCacheEnabled` switch, as this page currently knows it. */
  const [enabled, setEnabled] = React.useState(true);

  React.useEffect(() => {
    let live = true;
    setLoading(true);
    readPluginSettings()
      .then((settings) => {
        const on = settingBool(settings, "imageCacheEnabled");
        if (live) setEnabled(on);
        // The page's own switch and the prefetch queue agree at once.
        setImageCacheEnabled(on);
        return budgetFrom(settings);
      })
      .catch(() => 512)
      .then((budget) => {
        if (live) setBudgetMb(budget);
        return readImageStats(budget);
      })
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
  }, [props.tick]);

  /**
   * Save the budget and re-read: the stats answer for the budget they were
   * asked with, so the bar has to be asked again, not just redrawn.
   */
  const saveBudget = (next: number): void => {
    setNote("");
    writePluginSetting("imageCacheMb", settingNumberValue("imageCacheMb", next))
      .then(props.refresh)
      .catch(() => {
        setNote(t("sdl.settings.general.saveFailed"));
        props.refresh();
      });
  };

  /**
   * Empty the cache: the ledger and the files on disk. The images are fetched
   * again when a list needs them, so this is safe but costs bandwidth; the
   * stats are re-read afterwards, since the card counts what is left.
   */
  const clearCache = (): void => {
    setNote("");
    setClearing(true);
    clearDatabase({ what: "images" })
      .then(() => {
        toast(t("sdl.settings.general.done"));
        props.refresh();
      })
      .catch((error: unknown) => {
        toast(
          t("sdl.general.failed", {
            subject: t("sdl.settings.cache.clear.subject"),
            message: pluginErrorMessage(error),
          }),
          {
            variant: "danger",
          }
        );
        props.refresh();
      })
      .finally(() => {
        setClearing(false);
        setConfirmOpen(false);
      });
  };

  /**
   * The cache switch. Off means "no new images": the prefetch queue stops and
   * the backend refuses batches; the files already on disk keep being served
   * until the reader clears them.
   */
  const toggleCache = (on: boolean): void => {
    setEnabled(on);
    setImageCacheEnabled(on);
    setNote("");
    writePluginSetting("imageCacheEnabled", on)
      .then(props.refresh)
      .catch(() => {
        setNote(t("sdl.settings.general.saveFailed"));
        setEnabled(!on);
        setImageCacheEnabled(!on);
      });
  };

  // The budget the reader set, under the bar it moves: any change re-reads the
  // stats, because the usage figure is measured against the budget.
  const budgetRow =
    budgetMb === null ? null : (
      <Setting
        heading={t("sdl.settings.cache.budget")}
        sub={note || t("sdl.settings.cache.budgetHint")}
      >
        <NumberInput value={String(budgetMb)} onApply={saveBudget} unit="MB" />
      </Setting>
    );

  if (!stats) {
    if (loading) return <LoadingIndicator />;
    return (
      <>
        <div className="sdl-stats-empty">
          <span className="sdl-stats-none">
            {t("sdl.settings.general.statisticsUnavailable")}
          </span>
        </div>
        {budgetRow}
      </>
    );
  }

  const percent = Math.min(
    100,
    Math.round((stats.bytes / Math.max(1, stats.budget_bytes)) * 100)
  );
  const remaining = Math.max(0, stats.budget_bytes - stats.bytes);

  return (
    <>
      <Setting
        heading={t("sdl.settings.cache.media.images.enable")}
        sub={`${t("sdl.settings.cache.media.images.enableHint")}\n${t(
          "sdl.settings.cache.media.images.scope"
        )}`}
      >
        <FormSwitch
          id="sdl-image-cache-enabled"
          checked={enabled}
          onChange={() => toggleCache(!enabled)}
        />
      </Setting>

      <div className="setting">
        <Metrics>
          <Metric
            label={t("sdl.settings.cache.metric.files")}
            value={countText(stats.files)}
          />
          <Metric
            label={t("sdl.settings.cache.metric.missing")}
            value={
              enabled
                ? countText(stats.missing)
                : t("sdl.settings.cache.metric.paused")
            }
          />
          <Metric
            label={t("sdl.settings.cache.metric.failed")}
            value={countText(stats.failed)}
          />
          <Metric
            label={t("sdl.settings.cache.metric.avgSize")}
            value={sizeText(stats.avg_bytes)}
          />
          <Metric
            label={t("sdl.settings.cache.metric.dailyFetchedCount")}
            value={countText(stats.fetched_day)}
          />
          <Metric
            label={t("sdl.settings.cache.metric.dailyFetchedSize")}
            value={sizeText(stats.fetched_bytes_day)}
          />
          <Metric
            label={t("sdl.settings.cache.metric.dailyAccess")}
            value={countText(stats.accessed_day)}
          />
          <Metric
            label={t("sdl.settings.cache.metric.oldestAccess")}
            value={dateText(stats.oldest_access)}
          />
        </Metrics>
      </div>

      <div className="setting">
        <div>
          <h3>{t("sdl.settings.cache.usage")}</h3>
          <div className="sub-heading">
            {t("sdl.settings.cache.usage.used", {
              used: sizeText(stats.bytes),
              limit: sizeText(stats.budget_bytes),
            })}
          </div>
        </div>
        <div className="sdl-cache-usage">
          <ProgressBar now={percent} />
          <div className="sdl-cache-remaining">
            {t("sdl.settings.cache.usage.remaining", {
              percent,
              remaining: sizeText(remaining),
            })}
          </div>
        </div>
      </div>

      {budgetRow}

      <Setting
        heading={t("sdl.settings.cache.clearHeading")}
        sub={
          note ||
          t("sdl.settings.cache.clearHint", {
            files: countText(stats.files),
          })
        }
      >
        <Button
          variant="danger"
          disabled={loading || clearing || stats.files === 0}
          onClick={() => setConfirmOpen(true)}
        >
          {t("sdl.settings.general.clear")}
        </Button>
      </Setting>

      {confirmOpen ? (
        <ConfirmDialog
          title={t("sdl.settings.cache.clearHeading")}
          busy={clearing}
          onConfirm={clearCache}
          onClose={() => setConfirmOpen(false)}
        >
          <p>
            {t("sdl.settings.cache.clearHint", {
              files: countText(stats.files),
            })}
          </p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}
