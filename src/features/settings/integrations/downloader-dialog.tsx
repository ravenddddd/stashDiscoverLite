// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The downloader's own settings: address, account and, on qBittorrent 5.2+,
 * the choice between a password and an API key.
 *
 * The card row keeps the status, the settings button and the provider select;
 * everything that changes which client and account is used lives here. The
 * connection check is the same one the row runs, with the draft's values, and
 * its answer also carries qBittorrent's version — that is what decides
 * whether the token option exists on this build.
 */
import { downloaderCheck, type DownloaderCheck } from "@/api/downloader";
import { pluginErrorMessage, serverText } from "@/api/plugin-op";
import { downloaderKeys, downloaderSpec } from "@/config/downloaders";
import { settingText } from "@/config/settings-registry";
import { versionAtLeast } from "@/lib/versions";
import { t } from "@/lib/i18n";
import {
  autoCheckKey,
  autoFingerprint,
  downloaderFingerprintParts,
  setAutoArmed,
} from "../sources/auto-check";
import type { ConnectionResult } from "../sources/connection-status";
import { toastCheckFailure } from "../sources/check-toast";
import {
  Badge,
  Button,
  FormControl,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  Spinner,
} from "@/native/stash";
import { React } from "@/ui/react";
import { Tip } from "@/ui/tip";

export function DownloaderDialog(props: {
  settings: Record<string, unknown> | null;
  kind: string;
  /** The row's latest answer: the dialog opens on the state the row shows. */
  known?: ConnectionResult;
  onClose(): void;
  onSave(patch: Record<string, unknown>): void;
}): unknown {
  const spec = downloaderSpec(props.kind);
  const keys = downloaderKeys(props.kind);
  const isQb = props.kind === "qbittorrent";
  const [url, setUrl] = React.useState(() =>
    keys ? settingText(props.settings, keys.url) : ""
  );
  const [username, setUsername] = React.useState(() =>
    keys ? settingText(props.settings, keys.user) : ""
  );
  const [password, setPassword] = React.useState(() =>
    keys ? settingText(props.settings, keys.pass) : ""
  );
  const [authMode, setAuthMode] = React.useState(() =>
    isQb ? settingText(props.settings, "qbittorrentAuthMode") : "credential"
  );
  const [token, setToken] = React.useState(() =>
    isQb ? settingText(props.settings, "qbittorrentToken") : ""
  );
  const draft = {
    kind: props.kind,
    url: url.trim(),
    username: username.trim(),
    password: password.trim(),
    authMode: isQb ? authMode : "",
    token: isQb ? token : "",
  };
  const draftKey = JSON.stringify(draft);
  const [check, setCheck] = React.useState<DownloaderCheck | null>(
    props.known ?? null
  );
  const [checking, setChecking] = React.useState(false);
  const [checkedKey, setCheckedKey] = React.useState(
    props.known ? draftKey : ""
  );
  const inputRef = React.useRef(draft);
  inputRef.current = draft;
  const keyRef = React.useRef(draftKey);
  keyRef.current = draftKey;

  /**
   * The dialog is the row's only manual test now, so its answer is what arms
   * or disarms the automatic check for the values it tested.
   */
  const arm = (ok: boolean): void => {
    const current = inputRef.current;
    const fingerprint = autoFingerprint(
      downloaderFingerprintParts(
        current.kind,
        current.url,
        current.username,
        current.password,
        current.authMode || undefined,
        current.token || undefined
      )
    );
    void setAutoArmed(autoCheckKey(current.kind), ok, fingerprint).catch(
      () => undefined
    );
  };

  const run = React.useCallback((): Promise<DownloaderCheck> => {
    const current = inputRef.current;
    setChecking(true);
    return downloaderCheck({
      type: current.kind,
      url: current.url,
      username: current.username,
      password: current.password,
      authMode: current.authMode,
      token: current.token,
    })
      .then((result) => {
        setCheck(result);
        setCheckedKey(keyRef.current);
        arm(result.state === "ok");
        if (result.state !== "ok") {
          toastCheckFailure(
            spec?.name ?? props.kind,
            result.detail,
            result.hint
          );
        }
        return result;
      })
      .catch((error: unknown) => {
        const failure: DownloaderCheck = {
          state: "fail",
          detail: pluginErrorMessage(error),
        };
        setCheck(failure);
        setCheckedKey(keyRef.current);
        arm(false);
        toastCheckFailure(spec?.name ?? props.kind, failure.detail);
        return failure;
      })
      .finally(() => setChecking(false));
  }, []);

  const tested = !!check && checkedKey === draftKey && !checking;
  const canSave = tested && check?.state === "ok";
  const version = tested ? String(check?.version ?? "") : "";
  const showAuth =
    isQb && (version === "" || versionAtLeast(version, [5, 2, 0]));
  const useToken = showAuth && authMode === "token";
  const failure =
    tested && check?.state !== "ok"
      ? [serverText(check?.detail), serverText(check?.hint)]
          .filter(Boolean)
          .join(" · ")
      : "";
  const badge = checking
    ? {
        variant: "info",
        text: t("sdl.settings.integrations.general.check.checking"),
      }
    : !check
      ? {
          variant: "secondary",
          text: t("sdl.settings.integrations.general.statusUntested"),
        }
      : !tested
        ? {
            variant: "warning",
            text: t("sdl.settings.integrations.general.statusUntested"),
          }
        : check.state === "ok"
          ? {
              variant: "success",
              text: t("sdl.settings.integrations.general.check.ok"),
            }
          : {
              variant: "danger",
              text: t("sdl.settings.integrations.general.check.fail"),
            };

  return (
    <Modal show onHide={props.onClose} centered>
      <ModalHeader closeButton closeLabel={t("dp.download.close")}>
        <ModalTitle>{spec?.name ?? props.kind}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <div className="sdl-dialog-form">
          <div className="sdl-dialog-field">
            <label htmlFor="sdl-dl-url">
              {t("sdl.settings.integrations.downloader.url")}
            </label>
            <FormControl
              id="sdl-dl-url"
              className="input-control"
              value={url}
              onChange={(event: Event) =>
                setUrl((event.target as HTMLInputElement).value)
              }
            />
          </div>
          {showAuth ? (
            <div className="sdl-dialog-field">
              <label htmlFor="sdl-dl-auth">
                {t("sdl.settings.integrations.downloader.auth")}
              </label>
              <FormControl
                id="sdl-dl-auth"
                as="select"
                className="input-control"
                value={authMode}
                onChange={(event: Event) =>
                  setAuthMode((event.target as HTMLSelectElement).value)
                }
              >
                <option value="credential">
                  {t("sdl.settings.integrations.downloader.authCredentials")}
                </option>
                <option value="token">
                  {t("sdl.settings.integrations.downloader.authToken")}
                </option>
              </FormControl>
            </div>
          ) : null}
          {useToken ? (
            <div className="sdl-dialog-field">
              <label htmlFor="sdl-dl-token">
                {t("sdl.settings.integrations.downloader.authToken")}
              </label>
              <FormControl
                id="sdl-dl-token"
                className="input-control"
                type="password"
                value={token}
                onChange={(event: Event) =>
                  setToken((event.target as HTMLInputElement).value)
                }
              />
            </div>
          ) : (
            <>
              <div className="sdl-dialog-field">
                <label htmlFor="sdl-dl-user">
                  {t("sdl.settings.integrations.downloader.user")}
                </label>
                <FormControl
                  id="sdl-dl-user"
                  className="input-control"
                  value={username}
                  onChange={(event: Event) =>
                    setUsername((event.target as HTMLInputElement).value)
                  }
                />
              </div>
              <div className="sdl-dialog-field">
                <label htmlFor="sdl-dl-pass">
                  {t("sdl.settings.integrations.downloader.pass")}
                </label>
                <FormControl
                  id="sdl-dl-pass"
                  className="input-control"
                  type="password"
                  value={password}
                  onChange={(event: Event) =>
                    setPassword((event.target as HTMLInputElement).value)
                  }
                />
              </div>
            </>
          )}
        </div>
      </ModalBody>
      <ModalFooter>
        <span className="d-flex align-items-center mr-auto">
          <Tip label={failure}>
            <Badge variant={badge.variant} className="mr-2">
              {badge.text}
            </Badge>
          </Tip>
          <Button
            variant="secondary"
            disabled={checking}
            onClick={() => void run()}
          >
            {checking ? (
              <Spinner animation="border" size="sm" />
            ) : (
              t("sdl.settings.integrations.general.check.now")
            )}
          </Button>
        </span>
        <Button variant="secondary" onClick={props.onClose}>
          {t("dp.download.cancel")}
        </Button>
        <Button
          variant="primary"
          disabled={!canSave}
          title={
            canSave
              ? undefined
              : t("sdl.settings.integrations.general.saveNeedsTest")
          }
          onClick={() => {
            if (!keys) return;
            const patch: Record<string, unknown> = {
              [keys.url]: url.trim(),
              [keys.user]: username.trim(),
              [keys.pass]: password.trim(),
            };
            if (isQb) {
              patch.qbittorrentAuthMode = authMode;
              patch.qbittorrentToken = token.trim();
            }
            props.onSave(patch);
          }}
        >
          {t("dp.download.save")}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
