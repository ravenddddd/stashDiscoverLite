// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The scene dialog's Whisparr action.
 *
 * Only a StashDB scene can go to Whisparr (v3 identifies a scene by its
 * StashDB id), and only while the integration is ready — otherwise the action
 * is not drawn at all. A direct download owns the scene when its row exists;
 * a Whisparr row turns the button into its state.
 *
 * The row here is the ledger's, read once on open and after an action. Live
 * progress arrives with the poller's own refresh, not from this component.
 */
import { listDownloads, sceneKeyOf, startImport } from "@/api/downloads";
import { pluginErrorMessage } from "@/api/plugin-op";
import { whisparrPush, type WhisparrPushOverrides } from "@/api/whisparr";
import {
  isStashDbScene,
  whisparrReady,
  whisparrStatusLabel,
} from "@/config/whisparr";
import { t } from "@/lib/i18n";
import { Button } from "@/native/stash";
import { discoverBridge } from "@/stores/discover-bridge";
import { React } from "@/ui/react";
import { usePluginSettings } from "@/ui/use-plugin-settings";
import { modalState } from "../modal-state";
import { WhisparrPushChoice } from "./whisparr-push-choice";

const DONE_STATUSES = new Set(["done", "error", "cancelled"]);

interface SceneRow {
  endpoint?: unknown;
  scene?: { id?: unknown; title?: unknown; code?: unknown } | null;
}

function currentScene(): {
  endpoint: string;
  sceneId: string;
  title: string;
  code: string;
} | null {
  const row = modalState.modal as SceneRow | null;
  const sceneId = String(row?.scene?.id ?? "").trim();
  const endpoint = String(row?.endpoint ?? "").trim();
  if (!sceneId || !endpoint) return null;
  return {
    endpoint,
    sceneId,
    title: String(row?.scene?.title ?? ""),
    code: String(row?.scene?.code ?? ""),
  };
}

function toast(message: string, variant?: "danger"): void {
  try {
    discoverBridge().toast?.(message, variant ? { variant } : undefined);
  } catch {
    /* a page without the toast bridge keeps the button's state */
  }
}

export function WhisparrAction(): unknown {
  const settings = usePluginSettings();
  const scene = currentScene();
  const ready = Object.keys(settings).length ? whisparrReady(settings) : false;
  const sceneKey = scene ? sceneKeyOf(scene.endpoint, scene.sceneId) : "";
  const [row, setRow] = React.useState<{
    provider: string;
    status: string;
    progress: number;
  } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [choosing, setChoosing] = React.useState(false);

  const load = React.useCallback((): void => {
    if (!sceneKey) return;
    listDownloads([sceneKey])
      .then((rows) => setRow(rows[0] ?? null))
      .catch(() => setRow(null));
  }, [sceneKey]);

  React.useEffect(() => {
    setRow(null);
    load();
  }, [load]);

  if (!ready || !scene || !isStashDbScene(scene.endpoint)) return null;
  // A direct download owns the scene; Whisparr must not compete for it.
  if (row && row.provider !== "whisparr") return null;

  const status = String(row?.status ?? "");
  const push = (overrides?: WhisparrPushOverrides): void => {
    if (busy) return;
    setBusy(true);
    const input = {
      endpoint: scene.endpoint,
      sceneId: scene.sceneId,
      title: scene.title,
      code: scene.code,
    };
    whisparrPush(overrides ? { ...input, overrides } : input)
      .then(() => {
        toast(t("dp.whisparr.pushed"));
        load();
      })
      .catch((error: unknown) => toast(pluginErrorMessage(error), "danger"))
      .finally(() => setBusy(false));
  };
  const importNow = (): void => {
    if (busy || !sceneKey) return;
    setBusy(true);
    startImport(sceneKey)
      .then(() => {
        toast(t("dp.dl.importStarted"));
        load();
      })
      .catch((error: unknown) => toast(pluginErrorMessage(error), "danger"))
      .finally(() => setBusy(false));
  };

  const percent = Math.round(Number(row?.progress ?? 0) * 100);
  const label = !row
    ? t("dp.whisparr.push")
    : status === "done"
      ? t("dp.whisparr.import")
      : status === "error" || status === "cancelled"
        ? t("dp.whisparr.retry")
        : status === "downloading" && percent > 0
          ? `${whisparrStatusLabel(status)} ${percent}%`
          : whisparrStatusLabel(status);
  const actionable = !row || DONE_STATUSES.has(status);
  const onClick =
    !row || status === "error" || status === "cancelled"
      ? push
      : status === "done"
        ? importNow
        : undefined;

  return (
    <>
      <span className="sdl-push-split">
        <Button
          variant={actionable ? "primary" : "secondary"}
          className="sdl-whisparr-btn sdl-push-main"
          disabled={busy || !actionable}
          aria-label={label}
          title={t("dp.whisparr.actionHint")}
          onClick={() => onClick?.()}
        >
          <span>{label}</span>
        </Button>
        {!row ? (
          <Button
            variant="primary"
            className="sdl-push-caret"
            disabled={busy}
            aria-label={t("dp.whisparr.push")}
            title={t("dp.whisparr.push")}
            onClick={() => setChoosing(true)}
          >
            ▾
          </Button>
        ) : null}
      </span>
      {choosing ? (
        <WhisparrPushChoice
          settings={settings}
          onClose={() => setChoosing(false)}
          onPush={(overrides) => {
            setChoosing(false);
            push(overrides);
          }}
        />
      ) : null}
    </>
  );
}
