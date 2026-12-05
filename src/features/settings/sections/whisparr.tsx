// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The Whisparr card: one row that opens the editor dialog.
 *
 * The card keeps three things: the status badge (the last check's verdict, or
 * that there is no usable test yet), the settings button and the switch. The
 * badge carries the check's content in its tooltip, the same one the dialog's
 * footer draws, so both places say the same thing. Turning the switch on runs
 * the check first — a Whisparr that is not v3, or a root Stash cannot see,
 * would only fail later at push time.
 */
import { pluginErrorMessage } from "@/api/plugin-op";
import { whisparrCheck, type WhisparrCheck } from "@/api/whisparr";
import { settingFlag } from "@/config/plugin-settings";
import { settingText } from "@/config/settings-registry";
import { whisparrCheckTip, whisparrRoots } from "@/config/whisparr";
import { t } from "@/lib/i18n";
import { Badge, Button } from "@/native/stash";
import { React } from "@/ui/react";
import { Tip } from "@/ui/tip";
import { Setting } from "../fields/setting-section";
import { WhisparrDialog } from "../integrations/whisparr-dialog";
import { toastWhisparrFailure } from "../integrations/whisparr-toast";
import { Switch } from "./controls";
import { useSettingsForm } from "./form";

export function WhisparrSettings(): unknown {
  const { settings, loaded, save, saveMany, note } = useSettingsForm();
  const url = settingText(settings, "whisparrUrl");
  const apiKey = settingText(settings, "whisparrApiKey");
  const profileId = settingText(settings, "whisparrQualityProfileId");
  const roots = whisparrRoots(settings);
  const rootsKey = JSON.stringify(roots);
  const on = settingFlag(
    settings.whisparrEnabled,
    Boolean(url.trim() && apiKey.trim())
  );
  const [check, setCheck] = React.useState<WhisparrCheck | null>(null);
  const [testing, setTesting] = React.useState(false);
  const [open, setOpen] = React.useState(false);

  const inputRef = React.useRef({ url, apiKey, profileId, roots });
  inputRef.current = { url, apiKey, profileId, roots };
  const valuesKey = [url, apiKey, profileId, rootsKey].join("\n");
  const keyRef = React.useRef(valuesKey);
  keyRef.current = valuesKey;

  const run = React.useCallback((manual = false): Promise<WhisparrCheck> => {
    const current = inputRef.current;
    setTesting(true);
    return whisparrCheck({
      url: current.url,
      apiKey: current.apiKey,
      qualityProfileId: current.profileId,
      roots: current.roots,
    })
      .then((result) => {
        setCheck(result);
        toastWhisparrFailure(result, keyRef.current, manual);
        return result;
      })
      .catch((error: unknown) => {
        const failure: WhisparrCheck = {
          state: "fail",
          detail: pluginErrorMessage(error),
        };
        setCheck(failure);
        toastWhisparrFailure(failure, keyRef.current, manual);
        return failure;
      })
      .finally(() => setTesting(false));
  }, []);

  // The check runs when the endpoint values settle. Profile and mapping
  // changes re-run it too, because the answer carries their verdicts.
  React.useEffect(() => {
    if (!loaded) return;
    if (!url.trim() || !apiKey.trim()) {
      setCheck(null);
      return;
    }
    const timer = setTimeout(() => void run(), 800);
    return () => clearTimeout(timer);
  }, [loaded, url, apiKey, profileId, rootsKey, run]);

  const badge = testing
    ? {
        variant: "info",
        text: t("sdl.settings.integrations.general.check.checking"),
        tip: "",
      }
    : !check
      ? {
          variant: "secondary",
          text: t("sdl.settings.integrations.general.statusUntested"),
          tip: "",
        }
      : check.state === "ok"
        ? {
            variant: "success",
            text: t("sdl.settings.integrations.general.check.ok"),
            tip: whisparrCheckTip(check, false),
          }
        : {
            variant: "danger",
            text: t("sdl.settings.integrations.general.check.fail"),
            tip: whisparrCheckTip(check, false),
          };

  const status = on
    ? badge
    : {
        variant: "secondary",
        text: t("sdl.settings.integrations.whisparr.statusOff"),
        tip: "",
      };

  return (
    <>
      <Setting
        heading={t("sdl.settings.integrations.whisparr")}
        sub={t("sdl.settings.integrations.whisparr.hint")}
      >
        {loaded ? (
          <span className="sdl-dp-setting-controls">
            <Tip label={status.tip} tooltipClassName="sdl-whisparr-tip">
              <Badge variant={status.variant}>{status.text}</Badge>
            </Tip>
            <Button variant="secondary" onClick={() => setOpen(true)}>
              {t("sdl.settings.general.settings")}
            </Button>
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
      {note ? <Setting heading="">{note}</Setting> : null}
      {open && loaded ? (
        <WhisparrDialog
          settings={settings}
          onClose={() => setOpen(false)}
          onSave={(patch) => {
            saveMany(patch);
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}
