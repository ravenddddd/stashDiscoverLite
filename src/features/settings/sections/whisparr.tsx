// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The Whisparr card: the optional *arr backend that can take a scene from
 * search to a file in Stash.
 *
 * Its own check is the card's source of options: one call answers the
 * version, the quality profiles and root folders the selects offer, and
 * whether Stash can scan the mapped folder. The switch only turns on after a
 * successful check — a Whisparr that is not v3, or a root folder Stash cannot
 * see, would only fail later at push time.
 */
import { pluginErrorMessage, serverText } from "@/api/plugin-op";
import { whisparrCheck, type WhisparrCheck } from "@/api/whisparr";
import { settingFlag } from "@/config/plugin-settings";
import { settingText } from "@/config/settings-registry";
import { t } from "@/lib/i18n";
import { Badge, Button } from "@/native/stash";
import { discoverBridge } from "@/stores/discover-bridge";
import { React } from "@/ui/react";
import { Setting } from "../fields/setting-section";
import { PathPicker } from "../sources/path-picker";
import { Select, Switch, TextSetting } from "./controls";
import { useSettingsForm } from "./form";

/**
 * One failure, said out loud once per configuration and page session: the
 * automatic check runs on every visit, and a toast for the same broken values
 * on each of them is noise. A manual test always says it.
 */
const toasted = new Set<string>();

function toastFailure(
  result: WhisparrCheck,
  key: string,
  force: boolean
): void {
  if (result.state === "ok") return;
  const reason = [serverText(result.detail), serverText(result.hint)]
    .filter(Boolean)
    .join(" · ");
  if (!reason) return;
  if (!force && toasted.has(key)) return;
  toasted.add(key);
  try {
    discoverBridge().toast?.(
      t("dp.settings.checkFailedToast", {
        name: t("dp.settings.whisparr"),
        message: reason,
      }),
      { variant: "danger" }
    );
  } catch {
    /* a page without the toast bridge keeps the row's sentence */
  }
}

/**
 * The select's options: a placeholder first, so an empty setting is not drawn
 * as "the first entry is selected" — HTML shows the first option whenever the
 * value matches none, which read as a saved choice that was never made.
 */
function optionsWithFallback(
  options: Array<[string, string]>,
  value: string,
  empty: string,
  choose: string
): Array<[string, string]> {
  if (!options.length) return [["", empty]];
  const list: Array<[string, string]> = [["", choose], ...options];
  if (value && !options.some(([candidate]) => candidate === value)) {
    list.push([value, value]);
  }
  return list;
}

export function WhisparrSettings(): unknown {
  const { settings, loaded, save, note } = useSettingsForm();
  const url = settingText(settings, "whisparrUrl");
  const apiKey = settingText(settings, "whisparrApiKey");
  const profileId = settingText(settings, "whisparrQualityProfileId");
  const rootFolder = settingText(settings, "whisparrRootFolder");
  const stashPath = settingText(settings, "whisparrStashPath");
  const on = settingFlag(
    settings.whisparrEnabled,
    Boolean(url.trim() && apiKey.trim())
  );
  const [check, setCheck] = React.useState<WhisparrCheck | null>(null);
  const [testing, setTesting] = React.useState(false);
  const [picking, setPicking] = React.useState(false);

  const input = {
    url,
    apiKey,
    qualityProfileId: profileId,
    rootFolder,
    stashPath,
  };
  const inputRef = React.useRef(input);
  inputRef.current = input;
  const valuesKey = [url, apiKey, profileId, rootFolder, stashPath].join("\n");
  const keyRef = React.useRef(valuesKey);
  keyRef.current = valuesKey;

  const run = React.useCallback((manual = false): Promise<WhisparrCheck> => {
    setTesting(true);
    return whisparrCheck(inputRef.current)
      .then((result) => {
        setCheck(result);
        toastFailure(result, keyRef.current, manual);
        return result;
      })
      .catch((error: unknown) => {
        const failure: WhisparrCheck = {
          state: "fail",
          detail: pluginErrorMessage(error),
        };
        setCheck(failure);
        toastFailure(failure, keyRef.current, manual);
        return failure;
      })
      .finally(() => setTesting(false));
  }, []);

  // The check runs when the endpoint values settle. Profile and path changes
  // re-run it too, because the answer carries their verdicts.
  React.useEffect(() => {
    if (!loaded) return;
    if (!url.trim() || !apiKey.trim()) {
      setCheck(null);
      return;
    }
    const timer = setTimeout(() => void run(), 800);
    return () => clearTimeout(timer);
  }, [loaded, url, apiKey, profileId, rootFolder, stashPath, run]);

  const profiles = Array.isArray(check?.quality_profiles)
    ? check.quality_profiles
    : [];
  const roots = Array.isArray(check?.root_folders) ? check.root_folders : [];
  const health = Array.isArray(check?.health) ? check.health : [];
  const detail = [serverText(check?.detail), serverText(check?.hint)]
    .filter(Boolean)
    .join(" · ");
  const badge = testing
    ? t("dp.settings.checkChecking")
    : check
      ? t(
          check.state === "ok" ? "dp.settings.checkOk" : "dp.settings.checkFail"
        )
      : "";

  return (
    <>
      <Setting
        heading={t("dp.settings.whisparr")}
        sub={t("dp.settings.whisparrHint")}
      >
        {loaded ? (
          <span className="sdl-dp-setting-controls">
            {badge ? (
              <Badge
                variant={
                  testing
                    ? "info"
                    : check?.state === "ok"
                      ? "success"
                      : "danger"
                }
              >
                {badge}
              </Badge>
            ) : null}
            <Switch
              id="sdl-whisparr-enabled"
              checked={on}
              onChange={(next) => {
                if (!next) {
                  save("whisparrEnabled", false);
                  return;
                }
                void run(true).then((result) => {
                  if (result.state === "ok") save("whisparrEnabled", true);
                });
              }}
            />
          </span>
        ) : null}
      </Setting>
      {loaded ? (
        <>
          <Setting heading={t("dp.settings.whisparrUrl")}>
            <TextSetting
              value={url}
              onApply={(next) => save("whisparrUrl", next)}
            />
          </Setting>
          <Setting heading={t("dp.settings.whisparrKey")}>
            <TextSetting
              value={apiKey}
              secret
              onApply={(next) => save("whisparrApiKey", next)}
            />
          </Setting>
        </>
      ) : null}
      {loaded && url.trim() && apiKey.trim() ? (
        <>
          <Setting heading={t("dp.settings.whisparrProfile")}>
            <Select
              value={profileId}
              options={optionsWithFallback(
                profiles.map((entry) => [
                  String(entry.id),
                  entry.name || String(entry.id),
                ]),
                profileId,
                t("dp.settings.whisparrNoProfiles"),
                t("dp.settings.whisparrChoose")
              )}
              onChange={(next) => save("whisparrQualityProfileId", next)}
            />
          </Setting>
          <Setting heading={t("dp.settings.whisparrRoot")}>
            <Select
              value={rootFolder}
              options={optionsWithFallback(
                roots.map((entry) => [entry.path, entry.path]),
                rootFolder,
                t("dp.settings.whisparrNoRoots"),
                t("dp.settings.whisparrChoose")
              )}
              onChange={(next) => save("whisparrRootFolder", next)}
            />
          </Setting>
          <Setting
            heading={t("dp.settings.whisparrMapping")}
            sub={t("dp.settings.whisparrMappingHint")}
          >
            <span className="sdl-dp-setting-controls sdl-dp-whisparr-mapping">
              <TextSetting
                value={stashPath}
                onApply={(next) => save("whisparrStashPath", next)}
              />
              <Button variant="secondary" onClick={() => setPicking(true)}>
                {t("dp.download.mappingBrowse")}
              </Button>
            </span>
          </Setting>
          <Setting heading={t("dp.settings.whisparrCheck")} sub={detail}>
            <span className="sdl-dp-setting-controls">
              <Button
                variant="secondary"
                disabled={testing}
                onClick={() => void run(true)}
              >
                {t("dp.settings.checkNow")}
              </Button>
            </span>
          </Setting>
          {health.length ? (
            <Setting heading={t("dp.settings.whisparrHealth")}>
              <div className="sdl-dp-whisparr-health">
                {health.slice(0, 5).map((entry, index) => (
                  <div key={`${entry.type}-${index}`}>{entry.message}</div>
                ))}
              </div>
            </Setting>
          ) : null}
        </>
      ) : null}
      {note ? <Setting heading="">{note}</Setting> : null}
      {picking ? (
        <PathPicker
          start={stashPath}
          onPick={(path) => {
            save("whisparrStashPath", path);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </>
  );
}
