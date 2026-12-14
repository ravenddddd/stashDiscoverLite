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
import { downloaderCheck } from "@/api/downloader";
import { downloaderKeys, downloaderSpec } from "@/config/downloaders";
import { settingText } from "@/config/settings-registry";
import { versionAtLeast } from "@/lib/versions";
import { t } from "@/lib/i18n";
import {
  autoFingerprint,
  downloaderFingerprintParts,
} from "../sources/auto-check";
import type { ConnectionResult } from "../sources/connection-status";
import { useManualCheck } from "../sources/use-manual-check";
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
  // One identity for "the values this answer belongs to", shared by the
  // dialog's tested state and the row's armed fingerprint.
  const fingerprint = autoFingerprint(
    downloaderFingerprintParts(
      draft.kind,
      draft.url,
      draft.username,
      draft.password,
      draft.authMode,
      draft.token
    )
  );
  const { answer, tested, canSave, failure, badge, checking, run } =
    useManualCheck({
      id: draft.kind,
      fingerprint,
      known: props.known,
      name: spec?.name ?? props.kind,
      // `check` closes over the draft of the render that made the call.
      check: () =>
        downloaderCheck({
          type: draft.kind,
          url: draft.url,
          username: draft.username,
          password: draft.password,
          authMode: draft.authMode,
          token: draft.token,
        }),
    });
  const version = tested ? (answer?.version ?? "") : "";
  const showAuth =
    isQb && (version === "" || versionAtLeast(version, [5, 2, 0]));
  const useToken = showAuth && authMode === "token";

  return (
    <Modal show onHide={props.onClose} centered>
      <ModalHeader closeButton closeLabel={t("native.actions.close")}>
        <ModalTitle>{spec?.name ?? props.kind}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <div className="sdl-dialog-form">
          <div className="sdl-dialog-field">
            <label htmlFor="sdl-dl-url">
              {t("sdl.settings.providers.downloader.url")}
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
                {t("sdl.settings.providers.downloader.auth")}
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
                  {t("sdl.settings.providers.downloader.authCredentials")}
                </option>
                <option value="token">
                  {t("sdl.settings.providers.downloader.authToken")}
                </option>
              </FormControl>
            </div>
          ) : null}
          {useToken ? (
            <div className="sdl-dialog-field">
              <label htmlFor="sdl-dl-token">
                {t("sdl.settings.providers.downloader.authToken")}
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
                  {t("sdl.settings.providers.downloader.user")}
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
                  {t("sdl.settings.providers.downloader.pass")}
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
            onClick={() => void run(true)}
          >
            {checking ? (
              <Spinner animation="border" size="sm" />
            ) : (
              t("sdl.settings.general.connectionTest")
            )}
          </Button>
        </span>
        <Button variant="secondary" onClick={props.onClose}>
          {t("native.actions.cancel")}
        </Button>
        <Button
          variant="primary"
          disabled={!canSave}
          title={
            canSave
              ? undefined
              : t("sdl.settings.providers.general.saveNeedsTest")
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
          {t("sdl.settings.providers.general.save")}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
