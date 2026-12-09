// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * One media pool (shots or trailers) as the cache card draws it.
 *
 * The pools are tabs in `cache-section.tsx`, separate from the image cache on
 * purpose: a gallery fetch must not evict covers, and a few large previews
 * must not evict hundreds of stills. `stats.media` is a ledger read; opening
 * the page downloads nothing. The budget is the same setting the pool's trim
 * uses, so the usage figure and the field cannot disagree.
 */
import { clearDatabase } from "@/api/maintenance";
import { pluginErrorMessage } from "@/api/plugin-op";
import { readMediaStats, type MediaStats } from "@/api/stats";
import {
  readPluginSettings,
  writePluginSetting,
} from "@/config/plugin-settings";
import { t } from "@/lib/i18n";
import { LoadingIndicator } from "@/native/components/Shared/LoadingIndicator";
import { Button, ProgressBar } from "@/native/stash";
import { React } from "@/ui/react";
import { toast } from "@/ui/toast";
import { ConfirmDialog } from "@/ui/confirm-dialog";
import { Setting } from "../fields/setting-section";
import { NumberInput } from "../fields/number-input";
import {
  settingNumber,
  settingNumberValue,
  type SettingKey,
} from "@/config/settings-registry";
import {
  countText,
  dateText,
  Metric,
  Metrics,
  sizeText,
} from "../fields/stat-tile";

export type MediaPool = "shots" | "trailers";

const SETTING_KEY: Record<MediaPool, SettingKey> = {
  shots: "shotsCacheMb",
  trailers: "trailersCacheMb",
};

function budgetFrom(
  settings: Record<string, unknown>,
  pool: MediaPool
): number {
  return settingNumber(settings, SETTING_KEY[pool]);
}

export function MediaCachePool(props: {
  pool: MediaPool;
  /** The card's refresh clock; a new value re-reads the ledger. */
  tick: number;
  refresh(): void;
}): unknown {
  const pool = props.pool;
  const [stats, setStats] = React.useState<MediaStats | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [budgets, setBudgets] = React.useState<Record<
    MediaPool,
    number
  > | null>(null);
  const [note, setNote] = React.useState("");
  const [clearing, setClearing] = React.useState(false);
  const [confirm, setConfirm] = React.useState(false);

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
  }, [props.tick]);

  const saveBudget = (next: number): void => {
    const value = settingNumberValue(SETTING_KEY[pool], next);
    setNote("");
    writePluginSetting(SETTING_KEY[pool], value)
      .then(() => {
        setBudgets((current) =>
          current ? { ...current, [pool]: value } : current
        );
        props.refresh();
      })
      .catch(() => {
        setNote(t("sdl.settings.general.saveFailed"));
        props.refresh();
      });
  };

  const clearPool = (): void => {
    setClearing(true);
    clearDatabase({ what: pool })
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
        setConfirm(false);
      });
  };

  const data = stats?.[pool] ?? null;
  const budgetMb = budgets?.[pool] ?? null;
  const budgetRow =
    budgetMb === null ? null : (
      <Setting
        heading={t("sdl.settings.cache.budget")}
        sub={note || t("sdl.settings.cache.budgetHint")}
      >
        <NumberInput value={String(budgetMb)} onApply={saveBudget} unit="MB" />
      </Setting>
    );

  if (!data) {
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
    Math.round((data.bytes / Math.max(1, data.budget_bytes)) * 100)
  );
  const remaining = Math.max(0, data.budget_bytes - data.bytes);

  return (
    <>
      <div className="setting">
        <Metrics>
          <Metric
            label={t("sdl.settings.cache.metric.files")}
            value={countText(data.files)}
          />
          <Metric
            label={t("sdl.settings.cache.metric.failed")}
            value={countText(data.failed)}
          />
          <Metric
            label={t("sdl.settings.cache.metric.avgSize")}
            value={sizeText(data.avg_bytes)}
          />
          <Metric
            label={t("sdl.settings.cache.metric.dailyFetchedCount")}
            value={countText(data.fetched_day)}
          />
          <Metric
            label={t("sdl.settings.cache.metric.dailyFetchedSize")}
            value={sizeText(data.fetched_bytes_day)}
          />
          <Metric
            label={t("sdl.settings.cache.metric.dailyAccess")}
            value={countText(data.accessed_day)}
          />
          <Metric
            label={t("sdl.settings.cache.metric.oldestAccess")}
            value={dateText(data.oldest_access)}
          />
        </Metrics>
      </div>

      <div className="setting">
        <div>
          <h3>{t("sdl.settings.cache.usage")}</h3>
          <div className="sub-heading">
            {t("sdl.settings.cache.usage.used", {
              used: sizeText(data.bytes),
              limit: sizeText(data.budget_bytes),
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
            files: countText(data.files),
          })
        }
      >
        <Button
          variant="danger"
          disabled={loading || clearing || data.files === 0}
          onClick={() => setConfirm(true)}
        >
          {t("sdl.settings.general.clear")}
        </Button>
      </Setting>

      {confirm ? (
        <ConfirmDialog
          title={t("sdl.settings.cache.clearHeading")}
          busy={clearing}
          onConfirm={clearPool}
          onClose={() => setConfirm(false)}
        >
          <p>
            {t("sdl.settings.cache.clearHint", {
              files: countText(data.files),
            })}
          </p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}
