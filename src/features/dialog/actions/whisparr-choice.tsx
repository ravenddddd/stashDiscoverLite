/**
 * "Push to Whisparr": the one-push overrides for a StashDB scene.
 *
 * The main action uses the saved settings. This dialog is the manual override:
 * which root mapping the movie lands under, the quality profile, the tags the
 * movie carries inside Whisparr, and the Stash group and tags an import adds.
 * The options come from the same connection check the settings dialog uses,
 * so what the reader picks is what Whisparr already knows.
 */
import { pluginErrorMessage, serverText } from "@/api/plugin-op";
import {
  whisparrCheck,
  type WhisparrCheck,
  type WhisparrPushOverrides,
} from "@/api/whisparr";
import { settingText } from "@/config/settings-registry";
import {
  whisparrDownloadOnly,
  whisparrMovieTagIds,
  whisparrRoots,
  whisparrStashTagIds,
} from "@/config/whisparr";
import { useImportOptions } from "@/ui/hooks/use-import-options";
import { t } from "@/lib/i18n";
import {
  Button,
  FormControl,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from "@/native/stash";
import { MultiSelect, type MultiOption } from "@/ui/controls/multi-select";
import { React } from "@/ui/react";

export function WhisparrPushChoice(props: {
  settings: Record<string, unknown> | null;
  onClose(): void;
  onPush(overrides: WhisparrPushOverrides): void;
}): unknown {
  const settings = props.settings;
  const savedRoots = React.useMemo(() => whisparrRoots(settings), [settings]);
  const downloadOnly = whisparrDownloadOnly(settings);
  const savedProfile = settingText(settings, "whisparrQualityProfileId");
  const savedMovieTags = React.useMemo(
    () => whisparrMovieTagIds(settings),
    [settings]
  );
  const savedGroupId = settingText(settings, "whisparrGroupId");
  const savedGroupName = settingText(settings, "whisparrGroupName");
  const savedStashTags = React.useMemo(
    () => whisparrStashTagIds(settings),
    [settings]
  );

  const [rootIndex, setRootIndex] = React.useState(0);
  const [profileId, setProfileId] = React.useState(savedProfile);
  const [movieTags, setMovieTags] = React.useState<string[]>(savedMovieTags);
  const [groupId, setGroupId] = React.useState(savedGroupId);
  const [groupName, setGroupName] = React.useState(savedGroupName);
  const [stashTags, setStashTags] = React.useState<string[]>(savedStashTags);
  const [check, setCheck] = React.useState<WhisparrCheck | null>(null);
  const [checking, setChecking] = React.useState(true);
  const [failure, setFailure] = React.useState("");
  const [menuHost, setMenuHost] = React.useState<HTMLDivElement | null>(null);
  const { groups, groupOptions, tagOptions } = useImportOptions(!downloadOnly);

  React.useEffect(() => {
    whisparrCheck({
      url: settingText(settings, "whisparrUrl"),
      apiKey: settingText(settings, "whisparrApiKey"),
      qualityProfileId: savedProfile,
      roots: savedRoots,
      downloadOnly,
    })
      .then((result) => {
        setCheck(result);
        if (result.state !== "ok") {
          setFailure(
            [serverText(result.detail), serverText(result.hint)]
              .filter(Boolean)
              .join(" · ")
          );
        }
      })
      .catch((error: unknown) => setFailure(pluginErrorMessage(error)))
      .finally(() => setChecking(false));
  }, [settings, savedProfile, savedRoots, downloadOnly]);

  const profiles = Array.isArray(check?.quality_profiles)
    ? check.quality_profiles
    : [];
  const whisparrTags = Array.isArray(check?.tags) ? check.tags : [];

  const profileOptions: Array<[string, string]> = profiles.map((entry) => [
    String(entry.id),
    entry.name || String(entry.id),
  ]);
  if (profileId && !profileOptions.some(([value]) => value === profileId)) {
    profileOptions.unshift([profileId, profileId]);
  }
  const movieTagOptions: MultiOption[] = whisparrTags.map((entry) => ({
    id: String(entry.id),
    name: entry.label,
  }));
  const rootOptions = savedRoots.map(
    (entry, index) =>
      [
        String(index),
        index === 0
          ? t("sdl.settings.providers.whisparr.rootDefaultOption", {
              root: entry.root,
              tag: t("sdl.settings.providers.whisparr.defaultTag"),
            })
          : entry.root,
      ] as [string, string]
  );
  const root = savedRoots[rootIndex] ?? savedRoots[0];

  return (
    <Modal
      show
      onHide={props.onClose}
      centered
      className="sdl-whisparr-choice sdl-stacked-dialog"
    >
      <ModalHeader closeButton closeLabel={t("native.actions.close")}>
        <ModalTitle>{t("sdl.provider.whisparr.push")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <div ref={setMenuHost} className="sdl-dialog-form">
          <p className="sdl-dialog-hint text-muted">
            {t("sdl.provider.whisparr.pushHint")}
          </p>
          <div className="sdl-dialog-field">
            <label>{t("sdl.settings.providers.whisparr.root")}</label>
            <FormControl
              as="select"
              className="input-control"
              value={String(rootIndex)}
              onChange={(event: Event) =>
                setRootIndex(Number((event.target as HTMLSelectElement).value))
              }
            >
              {rootOptions.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </FormControl>
          </div>
          <div className="sdl-dialog-field">
            <label>{t("sdl.settings.providers.whisparr.profile")}</label>
            <FormControl
              as="select"
              className="input-control"
              value={profileId}
              onChange={(event: Event) =>
                setProfileId((event.target as HTMLSelectElement).value)
              }
            >
              {profileOptions.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </FormControl>
          </div>
          <div className="sdl-dialog-field">
            <label>{t("sdl.settings.providers.whisparr.movieTags")}</label>
            <MultiSelect
              options={movieTagOptions}
              value={movieTags}
              onChange={setMovieTags}
              placeholder={t("sdl.provider.policy.pick", {
                subject: t("native.tags"),
              })}
              portalTarget={menuHost}
            />
          </div>
          {downloadOnly ? null : (
            <>
              <div className="sdl-dialog-field">
                <label>
                  {t("sdl.provider.policy.addAfter", {
                    subject: t("native.groups"),
                  })}
                </label>
                <MultiSelect
                  options={groupOptions}
                  value={groupId ? [groupId] : []}
                  limit={1}
                  portalTarget={menuHost}
                  onChange={(next) => {
                    const id = next[next.length - 1] ?? "";
                    setGroupId(id);
                    setGroupName(
                      groups.find((group) => group.id === id)?.name ?? ""
                    );
                  }}
                  placeholder={t("sdl.provider.policy.pick", {
                    subject: t("native.groups"),
                  })}
                />
              </div>
              <div className="sdl-dialog-field">
                <label>
                  {t("sdl.provider.policy.addAfter", {
                    subject: t("native.tags"),
                  })}
                </label>
                <MultiSelect
                  options={tagOptions}
                  value={stashTags}
                  onChange={setStashTags}
                  placeholder={t("sdl.provider.policy.pick", {
                    subject: t("native.tags"),
                  })}
                  portalTarget={menuHost}
                />
              </div>
            </>
          )}
          {failure ? <div className="text-danger">{failure}</div> : null}
        </div>
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onClick={props.onClose}>
          {t("native.actions.cancel")}
        </Button>
        <Button
          variant="primary"
          disabled={checking || !!failure || !root}
          onClick={() =>
            props.onPush({
              root: root?.root ?? "",
              stashPath: root?.stashPath ?? "",
              qualityProfileId: profileId,
              movieTags,
              groupId: downloadOnly ? "" : groupId,
              groupName: downloadOnly ? "" : groupName,
              tagIds: downloadOnly ? [] : stashTags,
            })
          }
        >
          {t("native.actions.apply")}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
