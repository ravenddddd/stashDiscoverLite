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
import { t } from "@/lib/i18n";
import { setImageCacheEnabled } from "@/lib/image-cache";
import { Button, FormSwitch, ProgressBar } from "@/native/stash";
import { React } from "@/ui/react";
import { toast } from "@/ui/toast";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { Setting, SettingSection } from "../ui/setting-section";
import { NumberInput } from "../ui/number-input";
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
  const [budgetMb, setBudgetMb] = React.useState<number | null>(null);
  const [note, setNote] = React.useState("");
  const [clearing, setClearing] = React.useState(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  /** The `imageCacheEnabled` switch, as this page currently knows it. */
  const [enabled, setEnabled] = React.useState(true);
  const [tick, setTick] = React.useState(0);

  React.useEffect(() => {
    let live = true;
    setLoading(true);
    readPluginSettings()
      .then((settings) => {
        const on = settings.imageCacheEnabled !== false;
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
  }, [tick]);

  const refresh = (): void => setTick((value) => value + 1);

  /**
   * Save the budget and re-read: the stats answer for the budget they were
   * asked with, so the bar has to be asked again, not just redrawn.
   */
  const saveBudget = (next: number): void => {
    setNote("");
    writePluginSetting("imageCacheMb", next)
      .then(refresh)
      .catch(() => {
        setNote(t("dp.settings.saveFailed"));
        refresh();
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
        toast(t("dp.db.done"));
        refresh();
      })
      .catch((error: unknown) => {
        toast(t("dp.db.failed", { message: pluginErrorMessage(error) }), {
          variant: "danger",
        });
        refresh();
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
      .then(refresh)
      .catch(() => {
        setNote(t("dp.settings.saveFailed"));
        setEnabled(!on);
        setImageCacheEnabled(!on);
      });
  };

  const heading = t("dp.images.heading");
  const refreshControl = (
    <StatsRefresh
      label={t("dp.images.refresh")}
      disabled={loading}
      onClick={refresh}
    />
  );

  // The budget the reader set, under the bar it moves: any change re-reads the
  // stats, because the usage figure is measured against the budget.
  const budgetRow =
    budgetMb === null ? null : (
      <Setting
        heading={t("dp.images.budgetMb")}
        sub={note || t("dp.settings.imageCacheHint")}
      >
        <NumberInput value={String(budgetMb)} onApply={saveBudget} unit="MB" />
      </Setting>
    );

  if (!stats) {
    return (
      <SettingSection heading={heading} action={refreshControl}>
        <div className="sdr-stats-empty">
          <span className="sdr-stats-none">
            {loading ? "…" : t("dp.images.unavailable")}
          </span>
        </div>
        {budgetRow}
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
      <Setting heading={t("dp.images.enable")} sub={t("dp.images.enableHint")}>
        <FormSwitch
          id="sdr-image-cache-enabled"
          checked={enabled}
          onChange={() => toggleCache(!enabled)}
        />
      </Setting>

      <div className="setting">
        <Metrics>
          <Metric label={t("dp.images.files")} value={countText(stats.files)} />
          <Metric
            label={t("dp.images.missing")}
            value={enabled ? countText(stats.missing) : t("dp.images.paused")}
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

      {budgetRow}

      <Setting
        heading={t("dp.images.clearHeading")}
        sub={
          note || t("dp.images.clearHint", { files: countText(stats.files) })
        }
      >
        <Button
          variant="danger"
          disabled={loading || clearing || stats.files === 0}
          onClick={() => setConfirmOpen(true)}
        >
          {t("dp.images.clear")}
        </Button>
      </Setting>

      {confirmOpen ? (
        <ConfirmDialog
          title={t("dp.images.clearHeading")}
          busy={clearing}
          onConfirm={clearCache}
          onClose={() => setConfirmOpen(false)}
        >
          <p>{t("dp.images.clearHint", { files: countText(stats.files) })}</p>
        </ConfirmDialog>
      ) : null}
    </SettingSection>
  );
}
