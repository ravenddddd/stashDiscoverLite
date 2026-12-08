// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * "Download with…": pick the policy for this one push.
 *
 * The main push button uses the policy the settings resolve (the source's
 * own, else the default); this dialog is the manual override, and it only
 * picks a policy — the details live in the settings editor, not here.
 */
import { downloaderCategories } from "@/api/catalog";
import { callGQL } from "@/api/stash";
import { t, tn } from "@/lib/i18n";
import { downloaderSpec } from "@/config/downloaders";
import type { DownloaderSpec } from "@/config/downloaders";
import {
  Badge,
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

interface NameEntry {
  id?: string;
  name?: string;
}

/** The group and tag names of the ids on screen, as Stash spells them today. */
interface NamesData {
  findGroups?: { groups?: NameEntry[] };
  findTags?: { tags?: NameEntry[] };
}

function pills(ids: string[], names: Record<string, string>): unknown {
  return (
    <span className="sdl-pill-row">
      {ids.map((id) => (
        <Badge key={id} variant="secondary" className="tag-item">
          {names[id] ?? id}
        </Badge>
      ))}
    </span>
  );
}

function previewRows(
  profile: DownloadProfile,
  spec: DownloaderSpec | undefined,
  names: Record<string, string>,
  defaultPath: string
): Array<[string, unknown]> {
  // Every switch states its own value: a push that will be added paused must
  // not read the same as one with no flags at all.
  const flagWords = (label: string, on: boolean): string =>
    t("sdl.general.labelValue", {
      label,
      value: tn(on ? "true" : "false"),
    });
  const flags = [
    flagWords(t("sdl.dialog.download.startNow"), profile.startNow),
    flagWords(t("sdl.provider.downloader.sequential"), profile.sequential),
  ];
  if (spec?.caps.firstLast) {
    flags.push(
      flagWords(t("sdl.provider.downloader.firstLast"), profile.firstLast)
    );
  }
  const category = spec?.location === "category";
  const rows: Array<[string, unknown]> = [
    [
      category
        ? t("sdl.provider.downloader.category", {
            provider: spec?.name || t("sdl.general.downloader"),
          })
        : t("sdl.provider.downloader.downloadDir"),
      // The row states where the push lands: the policy's own directory, else
      // the downloader's default one. "—" says it could not be read, the same
      // way the mapping row does; a sentence about the field would read as a
      // value.
      category
        ? profile.category || tn("none")
        : profile.downloadDir || defaultPath || "—",
    ],
    [
      t("sdl.provider.downloader.previewFlags"),
      flags.join(t("sdl.general.joiner")),
    ],
  ];
  // An empty row says nothing the reader needs before a push; the downloader
  // shows the labels it actually got.
  if (profile.tags) {
    rows.push([
      spec?.labelField === "labels"
        ? t("sdl.provider.downloader.labels", {
            provider: spec?.name || t("sdl.general.downloader"),
          })
        : tn("tags"),
      profile.tags,
    ]);
  }
  // A download-only policy has no import half: the mapping and its actions
  // are not shown as empty rows, the mode replaces them. An importing one
  // lists its collections and tags by name, each on its own row.
  if (profile.downloadOnly) {
    rows.push([
      t("sdl.provider.downloader.mode"),
      t("sdl.provider.downloader.downloadOnly"),
    ]);
  } else {
    rows.push([
      t("sdl.provider.policy.mapping"),
      `${profile.pathFrom || "—"} → ${profile.pathTo || "—"}`,
    ]);
    if (profile.groupIds.length) {
      rows.push([
        t("sdl.provider.policy.addAfter", { subject: tn("groups") }),
        pills(profile.groupIds, names),
      ]);
    }
    if (profile.tagIds.length) {
      rows.push([
        t("sdl.provider.policy.addAfter", { subject: tn("tags") }),
        pills(profile.tagIds, names),
      ]);
    }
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
  const spec = downloaderSpec(props.provider);
  // A directory provider has one session-wide default; an empty policy shows
  // that path rather than a sentence about the field.
  const [defaultPath, setDefaultPath] = React.useState("");
  React.useEffect(() => {
    if (spec?.location !== "directory") return;
    let live = true;
    downloaderCategories(props.provider)
      .then((data) => {
        if (live) setDefaultPath(String(data?.defaultPath ?? ""));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [spec?.location, props.provider]);
  // The preview lists what an import will add; the ids alone mean nothing to
  // the reader, so their current names are fetched once per policy.
  const groupsKey = profile?.groupIds.join(",") ?? "";
  const tagsKey = profile?.tagIds.join(",") ?? "";
  const [names, setNames] = React.useState<Record<string, string>>({});
  React.useEffect(() => {
    const groupIds = groupsKey ? groupsKey.split(",") : [];
    const tagIds = tagsKey ? tagsKey.split(",") : [];
    if (!groupIds.length && !tagIds.length) {
      setNames({});
      return;
    }
    let live = true;
    callGQL<NamesData>(
      "query($groups:[ID!],$tags:[ID!]){" +
        "findGroups(ids:$groups){groups{id name}}" +
        "findTags(ids:$tags){tags{id name}}}",
      { groups: groupIds, tags: tagIds }
    )
      .then((data) => {
        if (!live) return;
        const next: Record<string, string> = {};
        for (const item of data?.findGroups?.groups ?? []) {
          if (item?.id && item.name) next[item.id] = item.name;
        }
        for (const item of data?.findTags?.tags ?? []) {
          if (item?.id && item.name) next[item.id] = item.name;
        }
        setNames(next);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [groupsKey, tagsKey]);
  return (
    <Modal
      show
      onHide={props.onClose}
      centered
      className="sdl-download-choice sdl-stacked-dialog"
    >
      <ModalHeader closeButton closeLabel={tn("actions.cancel")}>
        <ModalTitle>{t("sdl.dialog.download.title")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <p className="sdl-dp-hint">{t("sdl.dialog.download.hint")}</p>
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
              {item.builtin ? tn("actions.use_default") : item.name}
            </option>
          ))}
        </FormControl>
        {profile ? (
          <div className="sdl-dp-preview">
            {previewRows(profile, spec, names, defaultPath).map(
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
            {t("sdl.dialog.download.mappingMissing")}
          </div>
        ) : null}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onClick={props.onClose}>
          {tn("actions.cancel")}
        </Button>
        <Button
          variant="primary"
          disabled={!profile}
          onClick={() => props.onPick(chosen)}
        >
          {t("sdl.dialog.download.download")}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
