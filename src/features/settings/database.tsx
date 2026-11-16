// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The settings page's database section.
 *
 * The plugin's own SQLite file: what it holds, and the operations that are
 * worth having on a NAS. Deleting rows does not shrink the file, so the
 * reclaimable figure sits beside the compact action; and the one operation
 * that destroys what cannot be fetched again — the reader's decisions — needs
 * the word RESET, not a click.
 */
import {
  clearDatabase,
  type ClearTarget,
  readDatabaseStats,
  runDatabaseMaintenance,
  type DatabaseStats,
} from "@/api/maintenance";
import { pluginErrorMessage, runPluginOp } from "@/api/plugin-op";
import { SCHEMA_DOC_URL } from "@/constants";
import { boxNameForEndpoint } from "@/lib/box-name";
import { t } from "@/lib/i18n";
import { LoadingIndicator } from "@/native/LoadingIndicator";
import { Button, FormControl } from "@/native/stash";
import { React } from "@/ui/react";
import { toast } from "@/ui/toast";
import type { BoxLike } from "@/config/boxes";
import { discoverBridge } from "@/stores/discover-bridge";
import { ConfirmDialog } from "@/ui/confirm-dialog";
import { Setting, SettingSection } from "./fields/setting-section";
import {
  countText,
  Metric,
  Metrics,
  sizeText,
  StatsRefresh,
} from "./fields/stat-tile";

export function DatabaseSection(): unknown {
  const [stats, setStats] = React.useState<DatabaseStats | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState("");
  const [tick, setTick] = React.useState(0);
  const [resetWord, setResetWord] = React.useState("");
  const [source, setSource] = React.useState("");
  /** Which action's confirmation dialog is open, if any. */
  const [confirm, setConfirm] = React.useState<
    "vacuum" | "catalog" | "reset" | null
  >(null);

  // The ownership mirror every list filters "missing" with. The row probes it
  // the same way a list read does, so what it says is what the reader would get.
  const [owned, setOwned] = React.useState<{
    ok: boolean;
    detail: string;
    count: number;
  } | null>(null);
  React.useEffect(() => {
    let live = true;
    runPluginOp<{
      refreshed?: boolean;
      detail?: string;
      count?: number;
    }>({
      mode: "store",
      op: "catalog.refresh_owned",
      payload: {
        boxes: ((discoverBridge().boxes?.() ?? []) as BoxLike[]).map((box) => ({
          endpoint: box.endpoint,
          api_key: box.api_key || "",
        })),
      },
    })
      .then((value) => {
        if (!live) return;
        setOwned({
          ok: value?.refreshed === true,
          detail: String(value?.detail ?? ""),
          count: Number(value?.count) || 0,
        });
      })
      .catch((error: unknown) => {
        if (live) {
          setOwned({
            ok: false,
            detail: pluginErrorMessage(error),
            count: 0,
          });
        }
      });
    return () => {
      live = false;
    };
  }, [tick]);

  React.useEffect(() => {
    let live = true;
    setLoading(true);
    readDatabaseStats()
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

  const boxes = (discoverBridge().boxes?.() ?? []) as BoxLike[];
  const endpoints = boxes.map((box) => String(box.endpoint)).filter(Boolean);
  const chosen = source || endpoints[0] || "";

  /**
   * Runs one operation, reports it with a toast, re-reads the numbers, and
   * lets the caller close whatever asked for it (the dialog stays open with
   * its spinner until then).
   */
  const run = (
    label: string,
    work: Promise<unknown>,
    done?: () => void
  ): void => {
    setBusy(label);
    work
      .then(() => {
        toast(t("dp.db.done"));
        refresh();
      })
      .catch((error: unknown) => {
        toast(t("dp.db.failed", { message: pluginErrorMessage(error) }), {
          variant: "danger",
        });
      })
      .finally(() => {
        setBusy("");
        done?.();
      });
  };

  const clear = (
    label: string,
    what: ClearTarget,
    extra = {},
    done?: () => void
  ): void => {
    run(label, clearDatabase({ what, ...extra }), done);
  };

  const heading = t("dp.db.heading");
  const refreshControl = (
    <StatsRefresh
      label={t("dp.db.refresh")}
      disabled={loading || busy !== ""}
      onClick={refresh}
    />
  );

  if (!stats) {
    return (
      <SettingSection heading={heading} action={refreshControl}>
        {loading ? (
          <LoadingIndicator />
        ) : (
          <Setting heading={t("dp.db.unavailable")}>
            <span />
          </Setting>
        )}
      </SettingSection>
    );
  }

  return (
    <SettingSection heading={heading} action={refreshControl}>
      <div className="setting">
        <Metrics>
          <Metric label={t("dp.db.file")} value={sizeText(stats.file_bytes)} />
          <Metric label={t("dp.db.wal")} value={sizeText(stats.wal_bytes)} />
          <Metric
            label={t("dp.db.reclaimable")}
            value={sizeText(stats.free_bytes)}
            title={t("dp.db.reclaimableHint")}
          />
          <Metric
            label={t("dp.db.diskFree")}
            value={sizeText(stats.disk_free_bytes)}
            title={t("dp.db.diskFreeHint")}
          />
          <Metric
            label={t("dp.db.pages")}
            value={countText(stats.page_count)}
          />
          <Metric label={t("dp.db.journal")} value={stats.journal_mode} />
          <Metric
            label={t("dp.db.check")}
            value={
              stats.healthy ? t("dp.db.checkOk") : stats.quick_check.join("; ")
            }
          />
          <Metric
            label={t("dp.db.schema")}
            value={
              stats.schema_ok
                ? String(stats.schema_version)
                : `${stats.schema_version} ≠ ${stats.schema_expected}`
            }
            title={t("dp.db.schemaHint")}
            link={
              SCHEMA_DOC_URL
                ? { href: SCHEMA_DOC_URL, title: "doc/schema.md" }
                : undefined
            }
          />
        </Metrics>
      </div>

      <Setting heading={t("dp.db.owned")} sub={t("dp.db.ownedHint")}>
        <span className="sdl-dp-setting-controls">
          {owned === null ? null : owned.ok ? (
            <span className="sdl-dp-syncstate">
              {t("dp.db.ownedKeys", { n: owned.count })}
            </span>
          ) : (
            <span className="sdl-dp-syncstate text-danger">
              {t("dp.db.ownedFailed", { detail: owned.detail })}
            </span>
          )}
        </span>
      </Setting>

      <Setting heading={t("dp.db.vacuum")} sub={t("dp.db.vacuumHint")}>
        <Button
          variant="danger"
          disabled={busy !== ""}
          onClick={() => setConfirm("vacuum")}
        >
          {t("dp.db.vacuum")}
        </Button>
      </Setting>

      {endpoints.length ? (
        <Setting
          heading={t("dp.db.clearCatalog")}
          sub={t("dp.db.clearCatalogHint")}
        >
          <span className="sdl-dp-setting-controls">
            <FormControl
              className="input-control"
              as="select"
              value={chosen}
              disabled={busy !== ""}
              onChange={(event: Event) => {
                setSource((event.target as HTMLSelectElement).value);
              }}
            >
              {endpoints.map((endpoint) => (
                <option key={endpoint} value={endpoint}>
                  {boxNameForEndpoint(endpoint)}
                </option>
              ))}
            </FormControl>
            <Button
              variant="danger"
              disabled={busy !== "" || !chosen}
              onClick={() => setConfirm("catalog")}
            >
              {t("dp.db.clear")}
            </Button>
          </span>
        </Setting>
      ) : null}

      <Setting heading={t("dp.db.reset")} sub={t("dp.db.resetHint")}>
        <Button
          variant="danger"
          disabled={busy !== ""}
          onClick={() => setConfirm("reset")}
        >
          {t("dp.db.reset")}
        </Button>
      </Setting>

      {confirm ? (
        <ConfirmDialog
          title={t(
            confirm === "vacuum"
              ? "dp.db.vacuum"
              : confirm === "catalog"
                ? "dp.db.clearCatalog"
                : "dp.db.reset"
          )}
          busy={busy !== ""}
          disabled={confirm === "reset" && resetWord.trim() !== "RESET"}
          onConfirm={() => {
            const action = confirm;
            const close = () => setConfirm(null);
            if (action === "vacuum") {
              run(t("dp.db.vacuum"), runDatabaseMaintenance("vacuum"), close);
            } else if (action === "catalog") {
              clear(
                t("dp.db.clearCatalog"),
                "catalog",
                { endpoint: chosen },
                close
              );
            } else {
              clear(t("dp.db.reset"), "all", { confirm: "RESET" }, close);
            }
          }}
          onClose={() => setConfirm(null)}
        >
          <p>
            {t(
              confirm === "vacuum"
                ? "dp.db.vacuumHint"
                : confirm === "catalog"
                  ? "dp.db.clearCatalogHint"
                  : "dp.db.resetHint"
            )}
          </p>
          {confirm === "catalog" && chosen ? (
            <p className="sdl-confirm-detail">{boxNameForEndpoint(chosen)}</p>
          ) : null}
          {confirm === "reset" ? (
            <FormControl
              className="input-control sdl-db-reset-word"
              type="text"
              placeholder={t("dp.db.resetWord")}
              value={resetWord}
              onChange={(event: Event) => {
                setResetWord((event.target as HTMLInputElement).value);
              }}
            />
          ) : null}
        </ConfirmDialog>
      ) : null}
    </SettingSection>
  );
}
