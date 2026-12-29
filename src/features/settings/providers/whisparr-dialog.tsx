/**
 * The Whisparr editor: connection, quality, root mappings and import actions.
 *
 * Every root the plugin adds a movie to needs the path Stash knows it by, so
 * the dialog lists one mapping per Whisparr root folder. The first mapping is
 * the default a push uses; dragging reorders them. A passing full check is the
 * save gate: any field that changes what it verifies marks the answer stale,
 * while the import actions (group and Stash tags) do not — they never reach
 * Whisparr until an import runs.
 */
import Sortable from "sortablejs";
import { whisparrCheck, type WhisparrCheck } from "@/api/whisparr";
import {
  whisparrCheckTip,
  whisparrDownloadOnly,
  whisparrMovieTagIds,
  whisparrRoots,
  whisparrStashTagIds,
  type WhisparrRoot,
} from "@/config/whisparr";
import { settingText } from "@/config/settings-registry";
import { useImportOptions } from "@/ui/hooks/use-import-options";
import { t } from "@/lib/i18n";
import {
  Badge,
  Button,
  FormControl,
  Icon,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  Spinner,
  faArrowRight,
  faPhone,
  faPhoneSlash,
} from "@/native/stash";
import { React } from "@/ui/react";
import { InfoDialog } from "@/ui/controls/info-dialog";
import { MultiSelect, type MultiOption } from "@/ui/controls/multi-select";
import { IconToggle } from "@/ui/filters/icon-toggle";
import { Tip } from "@/ui/tip";
import { PathPicker } from "../sources/path-picker";
import { checkBadge, type CheckBadgeState } from "../sources/check-badge";
import { useManualCheck } from "../sources/use-manual-check";
import { Select, Switch } from "../sections/controls";
import { toastWhisparrFailure } from "./whisparr-toast";

/** A draft row needs a stable key for React while Sortable moves the nodes. */
interface DraftRoot extends WhisparrRoot {
  key: string;
}

/** The select's options with a placeholder, so an unset value is not drawn as
 * the first entry — HTML shows the first option whenever the value matches
 * none, which read as a saved choice that was never made. */
function withPlaceholder(
  options: Array<[string, string]>,
  value: string,
  choose: string
): Array<[string, string]> {
  const list: Array<[string, string]> = [["", choose], ...options];
  if (value && !options.some(([candidate]) => candidate === value)) {
    list.push([value, value]);
  }
  return list;
}

export function WhisparrDialog(props: {
  settings: Record<string, unknown>;
  onClose(): void;
  onSave(patch: Record<string, unknown>): void;
}): unknown {
  const [url, setUrl] = React.useState(() =>
    settingText(props.settings, "whisparrUrl")
  );
  const [apiKey, setApiKey] = React.useState(() =>
    settingText(props.settings, "whisparrApiKey")
  );
  const [profileId, setProfileId] = React.useState(() =>
    settingText(props.settings, "whisparrQualityProfileId")
  );
  const [downloadOnly, setDownloadOnly] = React.useState(() =>
    whisparrDownloadOnly(props.settings)
  );
  const nextKey = React.useRef(0);
  const blankRoot = (): DraftRoot => ({
    root: "",
    stashPath: "",
    probe: true,
    key: `r${nextKey.current++}`,
  });
  const seed = (list: WhisparrRoot[]): DraftRoot[] => {
    const rows = list.map((entry) => ({
      ...entry,
      key: `r${nextKey.current++}`,
    }));
    return rows.length > 0 ? rows : [blankRoot()];
  };
  const [roots, setRoots] = React.useState<DraftRoot[]>(() =>
    seed(whisparrRoots(props.settings))
  );
  const [movieTags, setMovieTags] = React.useState<string[]>(() =>
    whisparrMovieTagIds(props.settings)
  );
  const [groupId, setGroupId] = React.useState(() =>
    settingText(props.settings, "whisparrGroupId")
  );
  const [groupName, setGroupName] = React.useState(() =>
    settingText(props.settings, "whisparrGroupName")
  );
  const [stashTags, setStashTags] = React.useState<string[]>(() =>
    whisparrStashTagIds(props.settings)
  );
  const [picking, setPicking] = React.useState<number | null>(null);
  const [menuHost, setMenuHost] = React.useState<HTMLDivElement | null>(null);
  const [probeHelp, setProbeHelp] = React.useState(false);
  const hostRef = React.useRef<HTMLDivElement | null>(null);
  const rootsRef = React.useRef(roots);
  rootsRef.current = roots;

  const plainRoots = roots.map(({ root, stashPath, probe }) => ({
    root,
    stashPath,
    probe,
  }));
  const {
    answer: connectionResult,
    tested: connectionTested,
    checking: connecting,
    run: runConnection,
  } = useManualCheck<WhisparrCheck>({
    fingerprint: `${url.trim()}\n${apiKey.trim()}`,
    check: () =>
      whisparrCheck({
        url: url.trim(),
        apiKey: apiKey.trim(),
        qualityProfileId: "",
        roots: [],
        connectionOnly: true,
      }),
    onFailure: (result, key, manual) =>
      toastWhisparrFailure(result, key, manual),
  });
  const connectionAnswer = connectionTested ? connectionResult : null;
  const connected = connectionAnswer?.state === "ok";
  const { groups, groupOptions, tagOptions } = useImportOptions(
    connected && !downloadOnly
  );

  // The checked fields: a change here marks the full answer stale, while the
  // connection-only answer holds the option lists for the second stage.
  const fingerprint = JSON.stringify({
    url: url.trim(),
    apiKey: apiKey.trim(),
    profileId,
    roots: plainRoots,
    downloadOnly,
  });
  const {
    answer: check,
    tested,
    canSave: passed,
    checking: testing,
    run,
  } = useManualCheck<WhisparrCheck>({
    fingerprint,
    check: () =>
      whisparrCheck({
        url: url.trim(),
        apiKey: apiKey.trim(),
        qualityProfileId: profileId,
        roots: plainRoots,
        downloadOnly,
      }),
    onFailure: (result, key, manual) =>
      toastWhisparrFailure(result, key, manual),
  });

  // The connection stage runs once when the dialog opens with stored values.
  const [opened] = React.useState(() => ({
    url: url.trim(),
    apiKey: apiKey.trim(),
  }));
  React.useEffect(() => {
    if (!opened.url || !opened.apiKey) return;
    void runConnection(false);
  }, [opened, runConnection]);

  const profiles = Array.isArray(connectionAnswer?.quality_profiles)
    ? connectionAnswer.quality_profiles
    : [];
  const rootOptions = Array.isArray(connectionAnswer?.root_folders)
    ? connectionAnswer.root_folders
    : [];
  const whisparrTags = Array.isArray(connectionAnswer?.tags)
    ? connectionAnswer.tags
    : [];
  let badgeState: CheckBadgeState;
  if (connecting || testing) badgeState = "checking";
  else if (!connected) badgeState = connectionAnswer ? "fail" : "untested";
  else if (tested && check) badgeState = check.state === "ok" ? "ok" : "fail";
  else badgeState = "incomplete";
  const badge = checkBadge(badgeState);
  const activeAnswer = connected && tested && check ? check : connectionAnswer;
  const tip = connecting || testing ? "" : whisparrCheckTip(activeAnswer);

  const profileOptions = withPlaceholder(
    profiles.map((entry) => [String(entry.id), entry.name || String(entry.id)]),
    profileId,
    t("sdl.settings.providers.whisparr.choose")
  );

  const movieTagOptions: MultiOption[] = whisparrTags.map((entry) => ({
    id: String(entry.id),
    name: entry.label,
  }));
  const usedRoots = (index: number): Set<string> =>
    new Set(
      roots.map((entry, at) => (at === index ? "" : entry.root)).filter(Boolean)
    );

  const optionsForRoot = (index: number): Array<[string, string]> => {
    const used = usedRoots(index);
    const options = rootOptions
      .filter((entry) => entry.path && !used.has(entry.path))
      .map((entry) => [entry.path, entry.path] as [string, string]);
    const current = roots[index]?.root ?? "";
    if (current && !options.some(([value]) => value === current)) {
      options.push([current, current]);
    }
    return [["", t("sdl.settings.providers.whisparr.choose")], ...options];
  };

  const unusedRoot = rootOptions.find(
    (entry) => entry.path && !roots.some((root) => root.root === entry.path)
  );
  const hasEmptyRoot = roots.some((entry) => !entry.root.trim());

  const updateRoot = (index: number, patch: Partial<WhisparrRoot>): void => {
    setRoots((list) =>
      list.map((entry, at) => (at === index ? { ...entry, ...patch } : entry))
    );
  };

  // SortableJS moves the rows and the order is then re-emitted from the new
  // index. The handler runs outside React's render, so it reads the rows from
  // a ref rather than the closure it was created with.
  React.useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const sorter = Sortable.create(host, {
      handle: ".sdl-source-grip",
      animation: 150,
      ghostClass: "sdl-source-ghost",
      chosenClass: "sdl-source-chosen",
      onEnd(event) {
        const from = event.oldIndex;
        const to = event.newIndex;
        if (from === undefined || to === undefined || from === to) return;
        const list = [...rootsRef.current];
        const [moved] = list.splice(from, 1);
        if (!moved) return;
        list.splice(to, 0, moved);
        setRoots(list);
      },
    });
    return () => sorter.destroy();
  }, [connected]);

  return (
    <>
      <Modal
        show
        onHide={props.onClose}
        size="lg"
        centered
        className="sdl-whisparr-dialog"
      >
        <ModalHeader closeButton closeLabel={t("native.actions.close")}>
          <ModalTitle>{t("sdl.settings.providers.whisparr")}</ModalTitle>
        </ModalHeader>
        <ModalBody>
          <div ref={setMenuHost} className="sdl-dialog-form">
            <div className="sdl-dialog-field">
              <label htmlFor="sdl-wr-url">
                {t("sdl.settings.providers.whisparr.url")}
              </label>
              <FormControl
                id="sdl-wr-url"
                className="input-control"
                value={url}
                onChange={(event: Event) => {
                  setUrl((event.target as HTMLInputElement).value);
                }}
              />
            </div>
            <div className="sdl-dialog-field">
              <label htmlFor="sdl-wr-key">
                {t("sdl.settings.providers.whisparr.key")}
              </label>
              <FormControl
                id="sdl-wr-key"
                className="input-control"
                type="password"
                value={apiKey}
                onChange={(event: Event) => {
                  setApiKey((event.target as HTMLInputElement).value);
                }}
              />
            </div>
            {connected ? (
              <>
                <div className="sdl-dialog-field">
                  <label htmlFor="sdl-wr-download-only">
                    {t("sdl.settings.providers.whisparr.downloadOnly")}
                  </label>
                  <div className="d-flex align-items-center">
                    <Switch
                      id="sdl-wr-download-only"
                      checked={downloadOnly}
                      onChange={setDownloadOnly}
                    />
                    <span className="text-muted ml-2">
                      {t("sdl.settings.providers.whisparr.downloadOnlyHint")}
                    </span>
                  </div>
                </div>
                <div className="sdl-dialog-field">
                  <label>{t("sdl.settings.providers.whisparr.profile")}</label>
                  <Select
                    value={profileId}
                    options={profileOptions}
                    onChange={setProfileId}
                  />
                </div>
                <div className="sdl-dialog-field">
                  <label>
                    {t("sdl.settings.providers.whisparr.movieTags")}
                  </label>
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

                <div className="sdl-dialog-section sdl-whisparr-roots">
                  <div className="sdl-dialog-section-head">
                    <span>{t("sdl.settings.providers.whisparr.root")}</span>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!unusedRoot || hasEmptyRoot}
                      onClick={() => {
                        if (!unusedRoot || hasEmptyRoot) return;
                        setRoots((list) => [...list, blankRoot()]);
                      }}
                    >
                      {t("sdl.settings.providers.whisparr.addRoot")}
                    </Button>
                  </div>
                  <div className="sdl-dialog-rows" ref={hostRef}>
                    {roots.map((entry, index) => (
                      <div
                        key={entry.key}
                        className={`sdl-dialog-row${
                          downloadOnly ? " sdl-dialog-row-download-only" : ""
                        }`}
                      >
                        <span
                          className="sdl-source-grip"
                          aria-hidden="true"
                          title={t("sdl.settings.providers.whisparr.root")}
                        >
                          ⠿
                        </span>
                        <div
                          className={`sdl-root-pick${
                            index === 0 && entry.root
                              ? " sdl-root-default-on"
                              : ""
                          }`}
                        >
                          <FormControl
                            as="select"
                            className="input-control"
                            value={entry.root}
                            onChange={(event: Event) => {
                              const root = (event.target as HTMLSelectElement)
                                .value;
                              updateRoot(
                                index,
                                root ? { root } : { root: "", stashPath: "" }
                              );
                            }}
                          >
                            {optionsForRoot(index).map(([value, label]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </FormControl>
                          {index === 0 && entry.root ? (
                            <span className="sdl-root-default">
                              {t(
                                "sdl.settings.providers.whisparr.defaultMarker"
                              )}
                            </span>
                          ) : null}
                        </div>
                        {downloadOnly ? null : (
                          <>
                            <span
                              className="text-muted sdl-arrow"
                              aria-hidden="true"
                            >
                              <Icon icon={faArrowRight} />
                            </span>
                            <FormControl
                              className="input-control"
                              value={entry.stashPath}
                              placeholder={t(
                                "sdl.settings.providers.whisparr.mapping"
                              )}
                              readOnly
                            />
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setPicking(index)}
                            >
                              {t("sdl.settings.providers.general.browse")}
                            </Button>
                            <IconToggle
                              icon={entry.probe ? faPhone : faPhoneSlash}
                              label={t(
                                entry.probe
                                  ? "sdl.settings.providers.whisparr.probeOn"
                                  : "sdl.settings.providers.whisparr.probeOff"
                              )}
                              variant={entry.probe ? "secondary" : "warning"}
                              size="sm"
                              pressed={entry.probe}
                              onContextMenu={() => setProbeHelp(true)}
                              onClick={() =>
                                updateRoot(index, { probe: !entry.probe })
                              }
                            />
                          </>
                        )}
                        <Button
                          variant="secondary"
                          className="minimal"
                          title={t("sdl.settings.providers.whisparr.remove")}
                          aria-label={t(
                            "sdl.settings.providers.whisparr.remove"
                          )}
                          onClick={() =>
                            setRoots((list) =>
                              list.length > 1
                                ? list.filter((_entry, at) => at !== index)
                                : [blankRoot()]
                            )
                          }
                        >
                          ×
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>

                {!downloadOnly ? (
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
                ) : null}
              </>
            ) : null}
          </div>
        </ModalBody>
        <ModalFooter>
          <span className="d-flex align-items-center mr-auto">
            <Tip label={tip} tooltipClassName="sdl-dialog-tip">
              <Badge variant={badge.variant} className="mr-2">
                {badge.text}
              </Badge>
            </Tip>
            <Button
              variant="secondary"
              disabled={testing || connecting || (connected && hasEmptyRoot)}
              onClick={() => {
                if (!connected) {
                  void runConnection(true);
                  return;
                }
                void run(true);
              }}
            >
              {testing || connecting ? (
                <Spinner animation="border" size="sm" />
              ) : (
                t("sdl.settings.general.connectionTest")
              )}
            </Button>
          </span>
          <Button variant="secondary" onClick={props.onClose}>
            {t("native.actions.cancel")}
          </Button>
          <Tip
            label={
              passed
                ? undefined
                : t("sdl.settings.providers.general.saveNeedsTest")
            }
          >
            <Button
              variant="primary"
              disabled={!passed || testing || connecting || hasEmptyRoot}
              onClick={() => {
                props.onSave({
                  whisparrUrl: url.trim(),
                  whisparrApiKey: apiKey.trim(),
                  whisparrQualityProfileId: profileId,
                  whisparrRoots: JSON.stringify(
                    roots.map((entry) => ({
                      root: entry.root,
                      stashPath: entry.stashPath.trim(),
                      probe: entry.probe,
                    }))
                  ),
                  whisparrMovieTagIds: JSON.stringify(movieTags),
                  whisparrGroupId: groupId,
                  whisparrGroupName: groupName,
                  whisparrTagIds: JSON.stringify(stashTags),
                  whisparrDownloadOnly: downloadOnly,
                });
              }}
            >
              {t("sdl.settings.providers.general.save")}
            </Button>
          </Tip>
        </ModalFooter>
      </Modal>
      {picking !== null ? (
        <PathPicker
          start={roots[picking]?.stashPath ?? ""}
          onPick={(path) => {
            if (picking === null) return;
            updateRoot(picking, { stashPath: path });
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      ) : null}
      {probeHelp ? (
        <InfoDialog
          title={t("sdl.settings.providers.whisparr.probeHelpTitle")}
          paragraphs={[
            t("sdl.settings.providers.whisparr.probeHelpBody", {
              name: t("sdl.settings.providers.whisparr"),
            }),
          ]}
          onClose={() => setProbeHelp(false)}
        />
      ) : null}
    </>
  );
}
