// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The shot and trailer pools, each with its own budget and clear button.
 *
 * They are separate from the image cache on purpose: a gallery fetch must not
 * evict covers, and a few large previews must not evict hundreds of stills.
 * `stats.media` is a ledger read; opening the page downloads nothing. Each
 * budget is the same setting its pool's trim uses.
 */
import { clearDatabase } from "@/api/maintenance";
import { pluginErrorMessage } from "@/api/plugin-op";
import { readMediaStats, type MediaStats } from "@/api/stats";
import {
  readPluginSettings,
  writePluginSetting,
} from "@/config/plugin-settings";
import { t } from "@/lib/i18n";
import { Button, ProgressBar } from "@/native/stash";
import { React } from "@/ui/react";
import { toast } from "@/ui/toast";
import { ConfirmDialog } from "./confirm-dialog";
import { Setting, SettingSection } from "./setting-section";
import { NumberInput } from "./number-input";
import {
  countText,
  dateText,
  Metric,
  Metrics,
  sizeText,
  StatsRefresh,
} from "./stat-tile";

type Pool = "shots" | "trailers";

const DEFAULTS: Record<Pool, number> = { shots: 512, trailers: 2048 };
const SETTING_KEY: Record<Pool, string> = {
  shots: "shotsCacheMb",
  trailers: "trailersCacheMb",
};

function budgetFrom(settings: Record<string, unknown>, pool: Pool): number {
  const parsed = Number.parseInt(String(settings[SETTING_KEY[pool]] ?? ""), 10);
  return Number.isFinite(parsed) && parsed >= 16 ? parsed : DEFAULTS[pool];
}

export function MediaCacheSection(): unknown {
  const [stats, setStats] = React.useState<MediaStats | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [budgets, setBudgets] = React.useState<Record<Pool, number> | null>(
    null
  );
  const [note, setNote] = React.useState("");
  const [clearing, setClearing] = React.useState<Pool | null>(null);
  const [confirm, setConfirm] = React.useState<Pool | null>(null);
  const [tick, setTick] = React.useState(0);

  React.useEffect(() => {
    let live = true;
    setLoading(true);
    readPluginSettings()
      .then((settings) => {
        const next = {
          shots: budgetFrom(settings, "shots"),
          trailers: budgetFrom(settings, "trailers"),
        };
        if (live) setBudgets(next);
        return readMediaStats(next.shots, next.trailers);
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

  const saveBudget = (pool: Pool, next: number): void => {
    const value = Math.max(16, next);
    setNote("");
    writePluginSetting(SETTING_KEY[pool], value)
      .then(() => {
        setBudgets((current) =>
          current ? { ...current, [pool]: value } : current
        );
        refresh();
      })
      .catch(() => {
        setNote(t("dp.settings.saveFailed"));
        refresh();
      });
  };

  const clearPool = (): void => {
    if (!confirm) return;
    const pool = confirm;
    setClearing(pool);
    clearDatabase({ what: pool })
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
        setClearing(null);
        setConfirm(null);
      });
  };

  const refreshControl = (
    <StatsRefresh
      label={t("dp.images.refresh")}
      disabled={loading}
      onClick={refresh}
    />
  );

  const poolSection = (pool: Pool, heading: string): unknown => {
    const data = stats?.[pool] ?? null;
    const budgetMb = budgets?.[pool] ?? null;
    const budgetRow =
      budgetMb === null ? null : (
        <Setting
          heading={t("dp.images.budgetMb")}
          sub={note || t("dp.media.budgetHint")}
        >
          <NumberInput
            value={String(budgetMb)}
            onApply={(next) => saveBudget(pool, next)}
            unit="MB"
          />
        </Setting>
      );

    if (!data) {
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
      Math.round((data.bytes / Math.max(1, data.budget_bytes)) * 100)
    );
    const remaining = Math.max(0, data.budget_bytes - data.bytes);

    return (
      <SettingSection heading={heading} action={refreshControl}>
        <div className="setting">
          <Metrics>
            <Metric
              label={t("dp.images.files")}
              value={countText(data.files)}
            />
            <Metric
              label={t("dp.images.failed")}
              value={countText(data.failed)}
            />
            <Metric
              label={t("dp.images.avgSize")}
              value={sizeText(data.avg_bytes)}
            />
            <Metric
              label={t("dp.images.fetchedCount")}
              value={countText(data.fetched_day)}
            />
            <Metric
              label={t("dp.images.fetchedSize")}
              value={sizeText(data.fetched_bytes_day)}
            />
            <Metric
              label={t("dp.images.accessedDay")}
              value={countText(data.accessed_day)}
            />
            <Metric
              label={t("dp.images.oldestLabel")}
              value={dateText(data.oldest_access)}
            />
          </Metrics>
        </div>

        <div className="setting">
          <div>
            <h3>{t("dp.images.usage")}</h3>
            <div className="sub-heading">
              {t("dp.images.used")} {sizeText(data.bytes)} /{" "}
              {t("dp.images.budget")} {sizeText(data.budget_bytes)}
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
            note || t("dp.images.clearHint", { files: countText(data.files) })
          }
        >
          <Button
            variant="danger"
            disabled={loading || clearing !== null || data.files === 0}
            onClick={() => setConfirm(pool)}
          >
            {t("dp.images.clear")}
          </Button>
        </Setting>

        {confirm === pool ? (
          <ConfirmDialog
            title={t("dp.images.clearHeading")}
            busy={clearing === pool}
            onConfirm={clearPool}
            onClose={() => setConfirm(null)}
          >
            <p>{t("dp.images.clearHint", { files: countText(data.files) })}</p>
          </ConfirmDialog>
        ) : null}
      </SettingSection>
    );
  };

  return (
    <>
      {poolSection("shots", t("dp.media.shotsHeading"))}
      {poolSection("trailers", t("dp.media.trailersHeading"))}
    </>
  );
}
