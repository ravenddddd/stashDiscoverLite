// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * The database card's "clear the plugin's fields" row and its dialog.
 *
 * **It queues a task; it does not do the work.** Removing the state field from
 * a library is one mutation per studio and tag (only performers have a bulk
 * input that carries custom fields), so a page that ran it itself would have
 * to stay open for the whole job. Stash's plugin task runs in its own queue:
 * progress and the cancel button live in Settings → Tasks, and the work goes on
 * after this page is closed. The dialog only asks the two questions — rehearse
 * or not — and hands the answer over.
 *
 * The dialog is Stash's "clean generated files" one in shape: a header, the
 * counts of what a run would touch, a rehearsing switch, and the destructive
 * button in the footer. `ClearFields` clicked in Stash's own Tasks page
 * rehearses by default (its manifest `defaultArgs` say so); a real clear only
 * starts from here.
 */
import { callGQL } from "@/api/stash";
import { runPluginTask } from "@/api/catalog";
import { pluginErrorMessage } from "@/api/plugin-op";
import { STATE_FIELD } from "@/data/state-field";
import { t, tn } from "@/lib/i18n";
import { React } from "@/ui/react";
import {
  Button,
  Card,
  FormSwitch,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from "@/native/stash";
import { Setting } from "./fields/setting-section";

interface ClearCounts {
  performers: number;
  studios: number;
  tags: number;
}

/**
 * The same question the task discovers by (`NOT_NULL`), asked for counts only.
 * The three aliases are separate entity lists; one answer carries all three.
 */
const COUNT_QUERY = `query($f:[CustomFieldCriterionInput!]){
  performers: findPerformers(performer_filter:{custom_fields:$f}, filter:{per_page:0}){count}
  studios: findStudios(studio_filter:{custom_fields:$f}, filter:{per_page:0}){count}
  tags: findTags(tag_filter:{custom_fields:$f}, filter:{per_page:0}){count}
}`;

interface CountAnswer {
  performers?: { count?: number } | null;
  studios?: { count?: number } | null;
  tags?: { count?: number } | null;
}

async function readCounts(): Promise<ClearCounts> {
  const data = await callGQL<CountAnswer>(COUNT_QUERY, {
    f: [{ field: STATE_FIELD, modifier: "NOT_NULL" }],
  });
  return {
    performers: Number(data?.performers?.count) || 0,
    studios: Number(data?.studios?.count) || 0,
    tags: Number(data?.tags?.count) || 0,
  };
}

export function ClearFieldsSetting(): unknown {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Setting
        heading={t("sdl.settings.database.clearFields")}
        sub={t("sdl.settings.database.clearFields.hint")}
      >
        <Button
          variant="danger"
          className="sdl-clear-fields-open"
          onClick={() => setOpen(true)}
        >
          {t("sdl.settings.database.clearFields.open")}
        </Button>
      </Setting>
      {open ? <ClearFieldsDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** A record kind and what a run would touch; no control, only the number. */
function CountRow(props: { label: string; count?: number }): unknown {
  const suffix = props.count === undefined ? "" : ` (${props.count})`;
  return <Setting heading={`${props.label}${suffix}`} />;
}

function ClearFieldsDialog(props: { onClose(): void }): unknown {
  const [counts, setCounts] = React.useState<ClearCounts | null>(null);
  const [countError, setCountError] = React.useState("");
  const [dryRun, setDryRun] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    let live = true;
    readCounts()
      .then((value) => {
        if (live) setCounts(value);
      })
      .catch((cause: unknown) => {
        if (live) setCountError(pluginErrorMessage(cause));
      });
    return () => {
      live = false;
    };
  }, []);

  const start = (): void => {
    setBusy(true);
    setError("");
    runPluginTask("ClearFields", { dryRun: dryRun ? "true" : "false" })
      .then(() => {
        // No toast: the job list is where the run is followed, and the dialog
        // closing is the answer that it was queued.
        props.onClose();
      })
      .catch((cause: unknown) => {
        setError(
          t("sdl.general.failed", {
            subject: t("sdl.settings.database.clearFields.subject"),
            message: pluginErrorMessage(cause),
          })
        );
      })
      .finally(() => setBusy(false));
  };

  return (
    <Modal
      show
      onHide={() => {
        if (!busy) props.onClose();
      }}
      keyboard
      className="sdl-clear-fields-modal"
    >
      <ModalHeader closeButton closeLabel={t("sdl.general.close")}>
        <ModalTitle>{t("sdl.settings.database.clearFields")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <p>{t("sdl.settings.database.clearFields.hint")}</p>
        {countError ? (
          <p className="text-danger">
            {t("sdl.general.failed", {
              subject: t("sdl.settings.database.clearFields.subject"),
              message: countError,
            })}
          </p>
        ) : null}
        {/* One row per record kind, in Stash's own dialog shape: the label
            carries the count, and only the rehearsal is a control — there is
            nothing to choose between the three. */}
        <div className="setting-section">
          <Card>
            <CountRow label={tn("performers")} count={counts?.performers} />
            <CountRow label={tn("studios")} count={counts?.studios} />
            <CountRow label={tn("tags")} count={counts?.tags} />
            <Setting heading={tn("config.tasks.only_dry_run")}>
              <FormSwitch
                id="sdl-clear-fields-dry-run"
                checked={dryRun}
                onChange={() => setDryRun((value) => !value)}
              />
            </Setting>
          </Card>
        </div>
        {error ? <p className="text-danger">{error}</p> : null}
      </ModalBody>
      <ModalFooter>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => props.onClose()}
        >
          {t("dp.download.cancel")}
        </Button>
        <Button variant="danger" disabled={busy} onClick={start}>
          {t("sdl.settings.database.clearFields.start")}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
