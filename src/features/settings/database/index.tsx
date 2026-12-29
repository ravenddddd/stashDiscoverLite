/**
 * The settings page's database section.
 *
 * The plugin's own SQLite file: what it holds, and the operations that are
 * worth having on a NAS. Deleting rows does not shrink the file, so the
 * reclaimable figure sits beside the compact action — which appears only when
 * there is enough free space for it to be worth a rebuild. The one operation
 * that destroys what cannot be fetched again — the reader's decisions — needs
 * the word RESET, not a click.
 */
import {
  clearDatabase,
  type ClearTarget,
  readDatabaseStats,
  runDatabaseMaintenance,
  type DatabaseStats,
} from "@/api/database";
import { pluginErrorMessage } from "@/api/plugin-op";
import { boxNameForEndpoint } from "@/lib/box-name";
import { t } from "@/lib/i18n";
import { LoadingIndicator } from "@/native/components/Shared/LoadingIndicator";
import { Button, FormControl } from "@/native/stash";
import { React } from "@/ui/react";
import { toast } from "@/ui/toast";
import { discoverBridge } from "@/stores/discover-bridge";
import { useSourceBoxes } from "@/ui/hooks/use-source-boxes";
import { ConfirmDialog } from "@/ui/controls/confirm-dialog";
import { Setting, SettingSection } from "../fields/setting-section";
import { ClearFieldsSetting } from "./clear-fields";
import { BackupDbSetting } from "./backup";
import { ImportDbSetting } from "./import";
import {
  countText,
  Metric,
  Metrics,
  sizeText,
  StatsRefresh,
} from "../fields/stat-tile";

/** Reclaiming a few pages is not worth a full rebuild; 50 MB is. */
const VACUUM_MIN_FREE_BYTES = 50 * 1024 * 1024;

/** The word the reader types before the destructive reset; never translated. */
const RESET_WORD = "RESET";

export function DatabaseSection(): unknown {
  const [stats, setStats] = React.useState<DatabaseStats | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState("");
  const [tick, setTick] = React.useState(0);
  /** The next refresh runs a fresh `quick_check` instead of using the cache. */
  const forceCheck = React.useRef(false);
  const [resetWord, setResetWord] = React.useState("");
  const [source, setSource] = React.useState("");
  /** Which action's confirmation dialog is open, if any. */
  const [confirm, setConfirm] = React.useState<
    "vacuum" | "catalog" | "reset" | null
  >(null);

  React.useEffect(() => {
    let live = true;
    setLoading(true);
    const force = forceCheck.current;
    forceCheck.current = false;
    readDatabaseStats(force)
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

  const refresh = (force = false): void => {
    forceCheck.current = force;
    setTick((value) => value + 1);
  };

  const { boxes: sourceBoxes } = useSourceBoxes();
  const endpoints = (sourceBoxes ?? [])
    .map((box) => box.endpoint)
    .filter(Boolean);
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
        toast(t("sdl.settings.general.done"));
        refresh();
      })
      .catch((error: unknown) => {
        toast(
          t("sdl.general.failed", {
            subject: label,
            message: pluginErrorMessage(error),
          }),
          {
            variant: "danger",
          }
        );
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
    // A clear or reset removes rows the Discover lists are holding; reload
    // them on success, or the page keeps painting scenes that no longer exist
    // and the action looks like it did nothing.
    run(
      label,
      clearDatabase({ what, ...extra }).then(() => {
        discoverBridge().reload?.();
      }),
      done
    );
  };

  const heading = t("sdl.settings.section.database");
  const refreshControl = (
    <StatsRefresh
      label={t("sdl.settings.general.refresh")}
      disabled={loading || busy !== ""}
      onClick={() => refresh(true)}
    />
  );

  if (!stats) {
    return (
      <SettingSection heading={heading} action={refreshControl}>
        {loading ? (
          <LoadingIndicator />
        ) : (
          <Setting heading={t("sdl.settings.database.unavailable")}>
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
          <Metric
            label={t("sdl.settings.database.metric.file")}
            value={sizeText(stats.file_bytes)}
          />
          <Metric
            label={t("sdl.settings.database.metric.wal")}
            value={sizeText(stats.wal_bytes)}
          />
          <Metric
            label={t("sdl.settings.database.metric.reclaimable")}
            value={sizeText(stats.free_bytes)}
          />
          <Metric
            label={t("sdl.settings.database.metric.diskFree")}
            value={sizeText(stats.disk_free_bytes)}
          />
          <Metric
            label={t("sdl.settings.database.metric.pages")}
            value={countText(stats.page_count)}
          />
          <Metric
            label={t("sdl.settings.database.metric.journal")}
            value={stats.journal_mode}
          />
          <Metric
            label={t("sdl.settings.database.metric.check")}
            value={
              stats.healthy
                ? t("sdl.settings.database.metric.checkOk")
                : stats.quick_check.join("; ")
            }
          />
          <Metric
            label={t("sdl.settings.database.metric.schema")}
            value={
              stats.schema_ok
                ? String(stats.schema_version)
                : `${stats.schema_version} ≠ ${stats.schema_expected}`
            }
            tip={t("sdl.settings.database.metric.schemaHint")}
          />
        </Metrics>
      </div>

      {stats.free_bytes > VACUUM_MIN_FREE_BYTES ? (
        <Setting
          heading={t("sdl.settings.database.vacuum")}
          sub={t("sdl.settings.database.vacuumHint")}
        >
          <Button
            variant="danger"
            disabled={busy !== ""}
            onClick={() => setConfirm("vacuum")}
          >
            {t("sdl.settings.database.vacuum")}
          </Button>
        </Setting>
      ) : null}

      {endpoints.length ? (
        <Setting
          heading={t("sdl.settings.database.clearCatalog")}
          sub={t("sdl.settings.database.clearCatalogHint")}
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
              {t("sdl.settings.general.clear")}
            </Button>
          </span>
        </Setting>
      ) : null}

      {/* A copy of the plugin's own database, for a reinstall. */}
      <BackupDbSetting />
      {/* The same file, back: replacing the catalog, decisions and ledger. */}
      <ImportDbSetting />
      {/* The plugin's own field on Stash's records, cleared by a task. */}
      <ClearFieldsSetting />
      <Setting
        heading={t("sdl.settings.database.reset")}
        sub={t("sdl.settings.database.resetHint")}
      >
        <Button
          variant="danger"
          disabled={busy !== ""}
          onClick={() => setConfirm("reset")}
        >
          {t("sdl.settings.database.reset")}
        </Button>
      </Setting>

      {confirm ? (
        <ConfirmDialog
          title={t(
            confirm === "vacuum"
              ? "sdl.settings.database.vacuum"
              : confirm === "catalog"
                ? "sdl.settings.database.clearCatalog"
                : "sdl.settings.database.reset"
          )}
          busy={busy !== ""}
          disabled={confirm === "reset" && resetWord.trim() !== RESET_WORD}
          onConfirm={() => {
            const action = confirm;
            const close = () => setConfirm(null);
            if (action === "vacuum") {
              run(
                t("sdl.settings.database.vacuum"),
                runDatabaseMaintenance("vacuum"),
                close
              );
            } else if (action === "catalog") {
              clear(
                t("sdl.settings.database.clearCatalog"),
                "catalog",
                { endpoint: chosen },
                close
              );
            } else {
              clear(
                t("sdl.settings.database.reset"),
                "all",
                { confirm: "RESET" },
                close
              );
            }
          }}
          onClose={() => setConfirm(null)}
        >
          <p>
            {t(
              confirm === "vacuum"
                ? "sdl.settings.database.vacuumHint"
                : confirm === "catalog"
                  ? "sdl.settings.database.clearCatalogHint"
                  : "sdl.settings.database.resetHint"
            )}
          </p>
          {confirm === "catalog" && chosen ? (
            <p className="sdl-confirm-detail">{boxNameForEndpoint(chosen)}</p>
          ) : null}
          {confirm === "reset" ? (
            <FormControl
              className="input-control sdl-db-reset-word"
              type="text"
              placeholder={RESET_WORD}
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
