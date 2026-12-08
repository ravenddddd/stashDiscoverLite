// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The scene dialog's Whisparr action.
 *
 * Only a StashDB scene can go to Whisparr (v3 identifies a scene by its
 * StashDB id), and only while the provider is ready — otherwise the action
 * is not drawn at all. A direct download owns the scene when its row exists;
 * a Whisparr row turns the button into its state.
 *
 * The row here is the ledger's, read once on open and after an action. Live
 * progress arrives with the poller's own refresh, not from this component.
 */
import { listDownloads, sceneKeyOf, startImport } from "@/api/downloads";
import { pluginErrorMessage } from "@/api/plugin-op";
import { whisparrPush, type WhisparrPushOverrides } from "@/api/whisparr";
import { downloadStatusKey } from "@/config/download-status";
import { isStashDbScene, whisparrReady } from "@/config/whisparr";
import { isOwnedScene } from "@/data/scenes";
import { sceneDownloadsPath } from "@/features/downloads/address";
import { appUrl } from "@/lib/url";
import { t } from "@/lib/i18n";
import { Button, Spinner } from "@/native/stash";
import { React } from "@/ui/react";
import { toast } from "@/ui/toast";
import { usePluginSettings } from "@/ui/use-plugin-settings";
import { dialogState } from "../dialog-state";
import { WhisparrPushChoice } from "./whisparr-choice";

/** What the ledger row, if any, lets the button do. */
type Phase = "push" | "retry" | "import" | "status";

/** The wording for each actionable phase; `status` draws the row's own line. */
const PHASE_LABEL: Record<Exclude<Phase, "status">, string> = {
  push: "sdl.provider.whisparr.push",
  retry: "sdl.provider.whisparr.retry",
  import: "sdl.provider.whisparr.import",
};

function phaseOf(row: { status: string } | null): Phase {
  if (!row) return "push";
  if (row.status === "done") return "import";
  if (row.status === "error" || row.status === "cancelled") return "retry";
  return "status";
}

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
  const row = dialogState.item as SceneRow | null;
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
  const [loaded, setLoaded] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [choosing, setChoosing] = React.useState(false);
  // An owned scene has no acquisition half; only its ledger row is drawn.
  const owned = isOwnedScene(dialogState.item);

  const load = React.useCallback((): void => {
    if (!sceneKey) return;
    listDownloads([sceneKey])
      .then((rows) => {
        setRow(rows[0] ?? null);
        setLoaded(true);
      })
      .catch(() => {
        setRow(null);
        setLoaded(true);
      });
  }, [sceneKey]);

  React.useEffect(() => {
    setRow(null);
    setLoaded(false);
    load();
  }, [load]);

  if (!ready || !scene || !isStashDbScene(scene.endpoint)) return null;
  // The ledger read decides whether the action exists at all: drawing the push
  // button first would flash it out for a scene a direct download owns.
  if (!loaded) return null;
  if (row && row.provider !== "whisparr") return null;
  if (owned && !row) return null;

  const status = String(row?.status ?? "");
  /** Runs one ledger-backed action; the reloaded row is its own report. */
  const run = (request: () => Promise<unknown>): void => {
    if (busy) return;
    setBusy(true);
    request()
      .then(() => load())
      .catch((error: unknown) =>
        toast(pluginErrorMessage(error), { variant: "danger" })
      )
      .finally(() => setBusy(false));
  };
  const push = (overrides?: WhisparrPushOverrides): void => {
    const input = {
      endpoint: scene.endpoint,
      sceneId: scene.sceneId,
      title: scene.title,
      code: scene.code,
    };
    run(() => whisparrPush(overrides ? { ...input, overrides } : input));
  };
  const importNow = (): void => {
    if (!sceneKey) return;
    run(() => startImport(sceneKey));
  };
  // The row keeps its own page: the downloads list, narrowed by the same
  // search and source the toolbar shows, so the reader can widen it again.
  const downloadsUrl = appUrl(
    sceneDownloadsPath(scene.endpoint, scene.sceneId)
  );

  const percent = Math.round(Number(row?.progress ?? 0) * 100);
  const phase = owned ? "status" : phaseOf(row);
  const label =
    phase === "status"
      ? status === "downloading" && percent > 0
        ? `${t(downloadStatusKey(status))} ${percent}%`
        : t(downloadStatusKey(status))
      : t(PHASE_LABEL[phase]);
  // A state that has not finished yet leads with a spinner: the button is a
  // link to the row, not an action, so the spinner is the only sign it moves.
  const working = phase === "status" && status !== "imported";
  const actionable = phase !== "status";
  const onClick =
    phase === "push" || phase === "retry"
      ? push
      : phase === "import"
        ? importNow
        : undefined;
  // A status row is a link to its own downloads row; the other phases run
  // their action on the button itself.
  const buttonProps = actionable
    ? { disabled: busy, onClick: () => onClick?.() }
    : { href: downloadsUrl };

  const mainButton = (
    <Button
      variant={actionable ? "primary" : "secondary"}
      className="sdl-whisparr-btn sdl-push-main"
      aria-label={label}
      {...buttonProps}
    >
      {working ? <Spinner animation="border" size="sm" role="status" /> : null}
      <span>{label}</span>
    </Button>
  );

  return (
    <>
      {owned ? (
        mainButton
      ) : (
        <span className="sdl-push-split">
          {mainButton}
          {!row ? (
            <Button
              variant="primary"
              className="sdl-push-caret"
              disabled={busy}
              aria-label={t("sdl.provider.whisparr.push")}
              title={t("sdl.provider.whisparr.push")}
              onClick={() => setChoosing(true)}
            >
              ▾
            </Button>
          ) : null}
        </span>
      )}
      {choosing && !owned ? (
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
