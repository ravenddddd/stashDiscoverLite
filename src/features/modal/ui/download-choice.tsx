// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * "Download with…": pick the policy for this one push.
 *
 * The main push button uses the policy the settings resolve (the source's
 * own, else the default); this dialog is the manual override, and it only
 * picks a policy — the details live in the settings editor, not here.
 */
import { t } from "@/lib/i18n";
import { downloaderSpec } from "@/config/downloaders";
import type { DownloaderSpec } from "@/config/downloaders";
import {
  Button,
  FormControl,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from "@/native/stash";
import { React } from "@/ui/react";
import type { DownloadProfile } from "@/config/download-profiles";

function previewRows(
  profile: DownloadProfile,
  spec: DownloaderSpec | undefined
): Array<[string, string]> {
  const flags = [
    profile.startNow ? t("dp.download.startNow") : "",
    profile.sequential ? t("dp.download.sequential") : "",
    spec?.caps.firstLast && profile.firstLast ? t("dp.download.firstLast") : "",
  ].filter(Boolean);
  const actions: string[] = [];
  if (profile.groupName || profile.groupId) {
    actions.push(
      t("dp.download.previewGroup", {
        name: profile.groupName || profile.groupId,
      })
    );
  }
  if (profile.tagIds.length) {
    actions.push(t("dp.download.previewTags", { n: profile.tagIds.length }));
  }
  const category = spec?.location === "category";
  const rows: Array<[string, string]> = [
    [
      category ? t("dp.download.category") : t("dp.download.downloadDir"),
      category
        ? profile.category || t("dp.download.categoryNone")
        : profile.downloadDir || t("dp.download.downloadDirHint"),
    ],
    [t("dp.download.previewFlags"), flags.join(" · ") || "—"],
    [
      spec?.labelField === "labels"
        ? t("dp.download.labelsField")
        : t("dp.download.tagsField"),
      profile.tags || "—",
    ],
  ];
  // A download-only policy has no import half: the mapping and its actions
  // are not shown as empty rows, the mode replaces them.
  if (profile.downloadOnly) {
    rows.push([t("dp.download.mode"), t("dp.download.downloadOnly")]);
  } else {
    rows.push([
      t("dp.download.mapping"),
      `${profile.pathFrom || "—"} → ${profile.pathTo || "—"}`,
    ]);
    rows.push([t("dp.download.previewActions"), actions.join(" · ") || "—"]);
  }
  return rows;
}

export function DownloadChoiceDialog(props: {
  profiles: readonly DownloadProfile[];
  initialId: string;
  /** qB's half of a policy is shown differently from Transmission's. */
  provider: string;
  onPick(profileId: string): void;
  onClose(): void;
}): unknown {
  const [chosen, setChosen] = React.useState(
    () =>
      props.profiles.find((profile) => profile.id === props.initialId)?.id ??
      props.profiles[0]?.id ??
      ""
  );
  const profile =
    props.profiles.find((item) => item.id === chosen) ?? props.profiles[0];
  return (
    <Modal
      show
      onHide={props.onClose}
      centered
      className="sdl-download-choice sdl-stacked-dialog"
    >
      <ModalHeader closeButton closeLabel={t("dp.download.cancel")}>
        <ModalTitle>{t("dp.download.pushTitle")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <p className="sdl-dp-hint">{t("dp.download.pushHint")}</p>
        <FormControl
          className="input-control"
          as="select"
          value={chosen}
          onChange={(event: Event) =>
            setChosen((event.target as HTMLSelectElement).value)
          }
        >
          {props.profiles.map((item) => (
            <option key={item.id} value={item.id}>
              {item.builtin ? t("dp.download.defaultProfile") : item.name}
            </option>
          ))}
        </FormControl>
        {profile ? (
          <div className="sdl-dp-preview">
            {previewRows(profile, downloaderSpec(props.provider)).map(
              ([label, value]) => (
                <div key={label} className="sdl-dp-preview-row">
                  <span className="sdl-dp-preview-key">{label}</span>
                  <span className="sdl-dp-preview-value">{value}</span>
                </div>
              )
            )}
          </div>
        ) : null}
        {profile && !profile.downloadOnly && !profile.pathTo ? (
          <div className="sdl-dp-error text-danger">
            {t("dp.download.mappingMissing")}
          </div>
        ) : null}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onClick={props.onClose}>
          {t("dp.download.cancel")}
        </Button>
        <Button
          variant="primary"
          disabled={!profile}
          onClick={() => props.onPick(chosen)}
        >
          {t("dp.download.download")}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
