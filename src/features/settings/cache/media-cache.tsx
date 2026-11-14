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
import { LoadingIndicator } from "@/native/LoadingIndicator";
import { Button, ProgressBar } from "@/native/stash";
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

export type MediaPool = "shots" | "trailers";

const DEFAULTS: Record<MediaPool, number> = { shots: 512, trailers: 2048 };
const SETTING_KEY: Record<MediaPool, string> = {
  shots: "shotsCacheMb",
  trailers: "trailersCacheMb",
};

function budgetFrom(
  settings: Record<string, unknown>,
  pool: MediaPool
): number {
  const parsed = Number.parseInt(String(settings[SETTING_KEY[pool]] ?? ""), 10);
  return Number.isFinite(parsed) && parsed >= 16 ? parsed : DEFAULTS[pool];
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
    const value = Math.max(16, next);
    setNote("");
    writePluginSetting(SETTING_KEY[pool], value)
      .then(() => {
        setBudgets((current) =>
          current ? { ...current, [pool]: value } : current
        );
        props.refresh();
      })
      .catch(() => {
        setNote(t("dp.settings.saveFailed"));
        props.refresh();
      });
  };

  const clearPool = (): void => {
    setClearing(true);
    clearDatabase({ what: pool })
      .then(() => {
        toast(t("dp.db.done"));
        props.refresh();
      })
      .catch((error: unknown) => {
        toast(t("dp.db.failed", { message: pluginErrorMessage(error) }), {
          variant: "danger",
        });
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
        heading={t("dp.images.budgetMb")}
        sub={note || t("dp.media.budgetHint")}
      >
        <NumberInput value={String(budgetMb)} onApply={saveBudget} unit="MB" />
      </Setting>
    );

  if (!data) {
    return (
      <>
        {loading ? (
          <LoadingIndicator />
        ) : (
          <div className="sdl-stats-empty">
            <span className="sdl-stats-none">{t("dp.images.unavailable")}</span>
          </div>
        )}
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
          <Metric label={t("dp.images.files")} value={countText(data.files)} />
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
        <div className="sdl-cache-usage">
          <ProgressBar now={percent} />
          <div className="sdl-cache-remaining">
            {percent}% · {t("dp.images.remaining")} {sizeText(remaining)}
          </div>
        </div>
      </div>

      {budgetRow}

      <Setting
        heading={t("dp.images.clearHeading")}
        sub={note || t("dp.images.clearHint", { files: countText(data.files) })}
      >
        <Button
          variant="danger"
          disabled={loading || clearing || data.files === 0}
          onClick={() => setConfirm(true)}
        >
          {t("dp.images.clear")}
        </Button>
      </Setting>

      {confirm ? (
        <ConfirmDialog
          title={t("dp.images.clearHeading")}
          busy={clearing}
          onConfirm={clearPool}
          onClose={() => setConfirm(false)}
        >
          <p>{t("dp.images.clearHint", { files: countText(data.files) })}</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}
