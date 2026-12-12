/**
 * The scene dialog's Whisparr action.
 *
 * Only a StashDB scene can go to Whisparr (v3 identifies a scene by its
 * StashDB id), and only while the provider is ready — otherwise the action
 * is not drawn at all. A direct download owns the scene when its row exists;
 * a Whisparr row turns the button into a link to that row on the downloads
 * page, where every action on it lives.
 *
 * The row here is the ledger's, read once on open and after an action. Live
 * progress arrives with the poller's own refresh, not from this component.
 */
import { downloadsForScenes, sceneKeyOf } from "@/api/downloads";
import { pluginErrorMessage } from "@/api/plugin-op";
import { whisparrPush, type WhisparrPushOverrides } from "@/api/whisparr";
import { downloadStatusKey, showsProgress } from "@/config/download-status";
import { isStashDbScene, whisparrReady } from "@/config/whisparr";
import { sceneDownloadsPath } from "@/data/downloads-address";
import { appUrl } from "@/lib/url";
import { t } from "@/lib/i18n";
import { Button, Spinner } from "@/native/stash";
import { React } from "@/ui/react";
import { toast } from "@/ui/toast";
import { usePluginSettings } from "@/ui/hooks/use-plugin-settings";
import { dialogState } from "../dialog-state";
import { WhisparrPushChoice } from "./whisparr-choice";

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

export function WhisparrAction(props: { owned: boolean }): unknown {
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
  // An owned scene has no acquisition half: with a ledger row it draws that
  // row's state, and without one it offers a disabled entry instead of a
  // push — the movie is already in the library.
  const owned = props.owned;
  // The ledger read can outlive the dialog: closing it while the request is
  // in flight must not set state on a tree that is gone.
  const live = React.useRef(true);
  React.useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const load = React.useCallback((): void => {
    if (!sceneKey) return;
    downloadsForScenes([sceneKey])
      .then((rows) => rows[0] ?? null)
      .catch(() => null)
      .then((row) => {
        if (!live.current) return;
        setRow(row);
        setLoaded(true);
      });
  }, [sceneKey]);

  React.useEffect(() => {
    setRow(null);
    setLoaded(false);
    // Only a ready provider draws this action at all; reading before the
    // settings land would be a request whose answer cannot be shown.
    if (ready) load();
  }, [load, ready]);

  if (!ready || !scene || !isStashDbScene(scene.endpoint)) return null;
  // The ledger read decides whether the action exists at all: drawing the push
  // button first would flash it out for a scene a direct download owns.
  if (!loaded) return null;
  if (row && row.provider !== "whisparr") return null;
  const ownedLock = owned && !row;

  const status = String(row?.status ?? "");
  /** Runs one ledger-backed action; the reloaded row is its own report. */
  const run = (request: () => Promise<unknown>): void => {
    if (busy) return;
    setBusy(true);
    request()
      .then(() => {
        if (live.current) load();
      })
      .catch((error: unknown) => {
        if (live.current) {
          toast(pluginErrorMessage(error), { variant: "danger" });
        }
      })
      .finally(() => {
        if (live.current) setBusy(false);
      });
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
  // The row keeps its own page: the downloads list, narrowed by the same
  // search and source the toolbar shows, so the reader can widen it again.
  const downloadsUrl = appUrl(
    sceneDownloadsPath(scene.endpoint, scene.sceneId)
  );

  const percent = Math.round(Number(row?.progress ?? 0) * 100);
  const stateLabel =
    showsProgress(status) && percent > 0
      ? `${t(downloadStatusKey(status))} ${percent}%`
      : t(downloadStatusKey(status));
  const label = ownedLock
    ? t("sdl.filter.library.owned")
    : row
      ? stateLabel
      : t("sdl.provider.whisparr.push");
  // A state that has not finished yet leads with a spinner: the button is a
  // link to the row, not an action, so the spinner is the only sign it moves.
  const working = !!row && status !== "imported";
  // Before a row exists the button pushes; afterwards it is only the way to
  // that row, where the downloads page owns every action on it.
  const buttonProps = ownedLock
    ? { disabled: true }
    : row
      ? { href: downloadsUrl }
      : { disabled: busy, onClick: () => push() };

  const mainButton = (
    <Button
      variant={ownedLock || row ? "secondary" : "primary"}
      className={
        ownedLock
          ? "sdl-whisparr-btn sdl-push-main sdl-push-owned"
          : "sdl-whisparr-btn sdl-push-main"
      }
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
