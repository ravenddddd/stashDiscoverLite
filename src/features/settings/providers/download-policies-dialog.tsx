/**
 * The download-policies editor: one downloader's per-source policies.
 *
 * A policy is the qB category and flags, the downloader-path → library-path
 * mapping, and the Stash group and tags an import adds. Editing one never
 * changes a download already in flight.
 */
import { t } from "@/lib/i18n";
import {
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
  faWarning,
} from "@/native/stash";
import { React } from "@/ui/react";
import { LoadingIndicator } from "@/native/components/Shared/LoadingIndicator";
import { MultiSelect, type MultiOption } from "@/ui/controls/multi-select";
import { probeDownloadPath, type PathProbeResult } from "@/api/path-probe";
import { callGQL } from "@/api/stash";
import { downloaderCategories } from "@/api/downloader";
import { getStashBoxes } from "@/data/source-rows";
import {
  BUILTIN_ID,
  downloadProfiles,
  type DownloadProfile,
} from "@/config/download-profiles";
import { downloaderSpec } from "@/config/downloaders";
import { settingValue } from "@/config/settings-registry";
import { versionAtLeast } from "@/lib/versions";
import { PathPicker } from "../sources/path-picker";
import { probePasses, resultText } from "../import/import-path";
import { Tip } from "@/ui/tip";
import { toast } from "@/ui/toast";
import { useMountedRef } from "@/ui/hooks/use-mounted-ref";
import { Select, Switch } from "../sections/controls";
import { ProbeHelpDialog, ProbeToggle } from "./probe-toggle";

interface GroupRow {
  id: string;
  name: string;
  date?: string | null;
  front_image_path?: string | null;
  studio?: { name?: string } | null;
}

// The picker draws what Stash's own group select draws: the cover, then the
// name with the studio and the date under it.
const GROUPS_QUERY =
  "query{findGroups(filter:{per_page:-1}){groups{id name date front_image_path studio{name}}}}";
const TAGS_QUERY = "query{findTags(filter:{per_page:-1}){tags{id name}}}";

// qBittorrent grew the sequential and first/last switches in this release.
const SEQUENTIAL_VERSION: [number, number, number] = [4, 1, 0];
const SEQUENTIAL_TEXT = SEQUENTIAL_VERSION.join(".");

interface ProbeEntry {
  from: string;
  to: string;
  result: PathProbeResult;
}

interface DraftProfile extends DownloadProfile {
  /** This session's probe answer, bound to the pair it tested. */
  probeResult?: ProbeEntry;
}

function copies(list: readonly DownloadProfile[]): DraftProfile[] {
  return list.map((profile) => ({
    ...profile,
    tagIds: [...profile.tagIds],
    sources: [...profile.sources],
  }));
}

export function DownloadPoliciesDialog(props: {
  settings: Record<string, unknown> | null;
  onClose(): void;
  onSaveProfiles(list: DownloadProfile[]): void;
}): unknown {
  const [draft, setDraft] = React.useState<DraftProfile[]>(() =>
    copies(downloadProfiles(props.settings))
  );
  // What the policies were when the dialog opened. "Saved" means the pair on
  // screen is still that pair; editing it in this session makes it untested.
  const [baseline] = React.useState<DraftProfile[]>(() =>
    copies(downloadProfiles(props.settings))
  );
  const [selected, setSelected] = React.useState<string>(
    () => draft.find((profile) => !profile.builtin)?.id ?? BUILTIN_ID
  );
  const [groups, setGroups] = React.useState<GroupRow[]>([]);
  const [tags, setTags] = React.useState<GroupRow[]>([]);
  const [sources, setSources] = React.useState<
    Array<{ id: string; name: string }>
  >([]);
  const [categories, setCategories] = React.useState<
    Array<{ name: string; savePath: string }>
  >([]);
  const [defaultPath, setDefaultPath] = React.useState("");
  const [version, setVersion] = React.useState("");
  // The four picker reads below paint the editor only after all of them settle.
  // Otherwise the first frame shows an empty category, an empty source list and
  // a saved badge evaluated against a downloader path that has not arrived yet.
  const [editorReady, setEditorReady] = React.useState(false);
  // The downloader side is read from the category list; until it answers a
  // test would fall back to the provider's default path and prove the wrong
  // folder — the failure this dialog used to show right after opening.
  const [pathsReady, setPathsReady] = React.useState(false);
  // Whether that read succeeded. A failed read is not evidence that the saved
  // pair changed, so the dialog keeps trusting it.
  const [categoriesRead, setCategoriesRead] = React.useState(false);
  const [picking, setPicking] = React.useState(false);
  const [probeHelp, setProbeHelp] = React.useState(false);
  // The pane is where the picker menus belong: with a target they are
  // fixed-positioned inside the dialog instead of scrolling the page behind.
  const [menuHost, setMenuHost] = React.useState<HTMLDivElement | null>(null);
  const [testing, setTesting] = React.useState(false);
  const mounted = useMountedRef();
  const provider = String(settingValue(props.settings, "downloaderType") ?? "")
    .trim()
    .toLowerCase();
  const spec = downloaderSpec(provider);
  const canProbe = spec?.caps.listDirectory === true;
  const categoryLocation = spec?.location === "category";
  const providerName = spec?.name ?? provider;
  // The sequential switches are qBittorrent 4.1.0+ features; an unknown
  // version is not a reason to take them away.
  const versionOk =
    !categoryLocation || versionAtLeast(version, SEQUENTIAL_VERSION);
  // The switches' tooltip names the provider and the release that added them.
  const versionTip = versionOk
    ? ""
    : t("sdl.settings.providers.downloader.policies.needsVersion", {
        name: providerName,
        version: SEQUENTIAL_TEXT,
      });

  React.useEffect(() => {
    let live = true;
    let pending = 4;
    const settled = () => {
      pending -= 1;
      if (live && pending === 0) setEditorReady(true);
    };
    callGQL<{ findGroups?: { groups?: GroupRow[] } }>(GROUPS_QUERY)
      .then((data) => {
        if (live) setGroups(data?.findGroups?.groups ?? []);
      })
      .catch(() => undefined)
      .finally(settled);
    callGQL<{ findTags?: { tags?: GroupRow[] } }>(TAGS_QUERY)
      .then((data) => {
        if (live) setTags(data?.findTags?.tags ?? []);
      })
      .catch(() => undefined)
      .finally(settled);
    getStashBoxes()
      .then((boxes) => {
        if (!live) return;
        setSources(
          boxes.map((box) => ({
            id: String(box.endpoint).toLowerCase(),
            name: String(box.name || box.endpoint),
          }))
        );
      })
      .catch(() => undefined)
      .finally(settled);
    downloaderCategories()
      .then((data) => {
        if (!live) return;
        setCategories(data?.categories ?? []);
        setDefaultPath(String(data?.defaultPath ?? ""));
        setVersion(String(data?.version ?? ""));
        setCategoriesRead(true);
        setPathsReady(true);
      })
      .catch(() => {
        if (live) setPathsReady(true);
      })
      .finally(settled);
    return () => {
      live = false;
    };
  }, []);

  const current = draft.find((profile) => profile.id === selected) ?? draft[0];
  const skipProbe = current?.probe === false;

  const updateById = (id: string, patch: Partial<DraftProfile>): void => {
    setDraft((list) =>
      list.map((profile) =>
        profile.id === id ? { ...profile, ...patch } : profile
      )
    );
  };
  const update = (patch: Partial<DownloadProfile>): void => {
    if (current) updateById(current.id, patch);
  };

  /** Whether another policy already claims this source. */
  const takenByOther = (endpoint: string): boolean =>
    draft.some(
      (profile) =>
        !profile.builtin &&
        profile.id !== current?.id &&
        profile.sources.includes(endpoint)
    );

  const categoryPathFor = (category: string): string => {
    if (!category) return defaultPath;
    const found = categories.find((item) => item.name === category);
    return found?.savePath || defaultPath;
  };

  // qB's path comes from its category; Transmission names a directory, and
  // an empty one means the session default.
  const mappingFromFor = (profile: DownloadProfile | undefined): string =>
    categoryLocation
      ? categoryPathFor(profile?.category ?? "")
      : profile?.downloadDir || defaultPath;
  const mappingFrom = mappingFromFor(current);

  const savedMappingUsing = (profile: DraftProfile, from: string): boolean => {
    const saved = baseline.find((entry) => entry.id === profile.id);
    if (!saved?.pathFrom || !saved.pathTo) return false;
    const selectorChanged = categoryLocation
      ? profile.category !== saved.category
      : profile.downloadDir !== saved.downloadDir;
    return (
      !selectorChanged &&
      profile.pathTo === saved.pathTo &&
      (!categoriesRead || from === saved.pathFrom) &&
      profile.probe === saved.probe
    );
  };
  const probeFor = (
    profile: DraftProfile,
    from: string
  ): PathProbeResult | null => {
    const entry = profile.probeResult;
    if (!entry) return null;
    return entry.from === from.trim() && entry.to === profile.pathTo.trim()
      ? entry.result
      : null;
  };
  const testedFor = (
    profile: DraftProfile | undefined,
    from = mappingFromFor(profile)
  ): PathProbeResult | null => {
    if (!profile) return null;
    if (profile.probe === false) {
      return from && profile.pathTo ? { ok: true } : null;
    }
    return (
      probeFor(profile, from) ??
      (savedMappingUsing(profile, from) ? { ok: true } : null)
    );
  };
  const issueFor = (profile: DraftProfile): "path" | "test" | null => {
    if (profile.downloadOnly) return null;
    const from = mappingFromFor(profile);
    if (probePasses(testedFor(profile, from))) return null;
    return !from || !profile.pathTo ? "path" : "test";
  };
  const issueText = (profile: DraftProfile, issue: "path" | "test"): string =>
    t(
      issue === "path"
        ? "sdl.settings.providers.downloader.policies.saveNeedsPath"
        : "sdl.settings.providers.downloader.policies.saveNeedsTest",
      { name: profile.name }
    );
  const rows = draft.map((profile) => {
    // Wait for the picker reads before judging a saved policy: before the
    // category list answers its downloader path is still unknown.
    const issue = editorReady ? issueFor(profile) : null;
    return {
      profile,
      issue,
      warning: issue ? issueText(profile, issue) : "",
    };
  });
  const blocker = rows.find((row) => row.issue !== null);
  const blockerText = blocker?.warning ?? "";

  // A fresh probe for the pair on screen wins over the saved state: an
  // explicit failure must not look savable. The saved state only answers when
  // there is no answer for this pair in the session.
  const tested = testedFor(current, mappingFrom);
  const failed = tested !== null && !probePasses(tested);
  // The failure's sentence is the badge's hint: the same wording the import
  // path setting uses, so one probe reads the same in both places.
  const failureText = failed ? (resultText(tested)?.text ?? "") : "";

  /**
   * Tests the pair. Taking the downloader path as an argument lets a category
   * or directory change test the new path before the state update lands. A
   * provider without a listing call saves the pair unverified.
   */
  const runProbe = (
    downloaderPath = mappingFrom,
    stashPath = current?.pathTo ?? ""
  ): void => {
    const profileId = current?.id;
    if (!profileId || !stashPath || !pathsReady) return;
    const from = downloaderPath.trim();
    const to = stashPath.trim();
    setTesting(true);
    updateById(profileId, { probeResult: undefined });
    const finish = (result: PathProbeResult): void => {
      const storedFrom = String(result.downloader_path ?? from).trim() || from;
      const storedTo = String(result.stash_path ?? to).trim() || to;
      updateById(profileId, {
        probeResult: { from: storedFrom, to: storedTo, result },
        ...(result.ok && result.downloader_path && result.stash_path
          ? { pathFrom: result.downloader_path, pathTo: result.stash_path }
          : {}),
      });
      const failure = resultText(result);
      if (failure && mounted.current) {
        toast(failure.text, { variant: "danger" });
      }
    };
    probeDownloadPath(stashPath, {
      downloaderPath,
      skipTest: !canProbe || skipProbe,
    })
      .then(finish)
      .catch((error: unknown) =>
        finish({ error: "failed", detail: String(error) })
      )
      .finally(() => setTesting(false));
  };

  const badgeState = failed
    ? "failed"
    : skipProbe
      ? "skipped"
      : tested?.ok
        ? "ok"
        : "untested";
  const badge = {
    failed: {
      className: "badge bg-danger",
      text: t("sdl.settings.providers.general.check.fail"),
    },
    skipped: {
      className: "badge bg-secondary",
      text: t("sdl.settings.providers.general.statusSkipped"),
    },
    ok: {
      className: "badge bg-success",
      text: t("sdl.settings.providers.general.check.ok"),
    },
    untested: {
      className: "badge bg-secondary",
      text: t("sdl.settings.providers.general.statusUntested"),
    },
  }[badgeState];
  const stateBadge = (
    <span className={badge.className} aria-label={failureText || undefined}>
      {badge.text}
    </span>
  );

  const groupOptions: MultiOption[] = groups.map((group) => ({
    id: group.id,
    name: group.name,
    image: group.front_image_path || undefined,
    details: [group.studio?.name, group.date].filter((line): line is string =>
      Boolean(line)
    ),
  }));
  const tagOptions: MultiOption[] = tags.map((tag) => ({
    id: tag.id,
    name: tag.name,
  }));
  const sourceOptions: MultiOption[] = sources;

  return (
    <>
      <Modal
        show
        onHide={props.onClose}
        size="lg"
        centered
        className="sdl-download-policies"
      >
        <ModalHeader closeButton closeLabel={t("native.actions.close")}>
          <ModalTitle>
            {t("sdl.settings.providers.downloader.policies.title", {
              provider: providerName,
            })}
          </ModalTitle>
        </ModalHeader>
        <ModalBody>
          <div className="sdl-dp-pane" ref={setMenuHost}>
            <div className="sdl-dp-list">
              {rows.map(({ profile, issue, warning }) => (
                <button
                  type="button"
                  key={profile.id}
                  className={
                    profile.id === current?.id
                      ? "sdl-dp-item sdl-dp-on"
                      : "sdl-dp-item"
                  }
                  onClick={() => setSelected(profile.id)}
                >
                  <span>
                    {profile.builtin
                      ? t("native.actions.use_default")
                      : profile.name}
                    {issue ? (
                      <Tip label={warning}>
                        <span className="sdl-dp-warn" aria-label={warning}>
                          <Icon icon={faWarning} />
                        </span>
                      </Tip>
                    ) : null}
                  </span>
                  {profile.builtin ? (
                    <small>
                      {t("sdl.settings.providers.downloader.policies.builtin")}
                    </small>
                  ) : null}
                </button>
              ))}
              <button
                type="button"
                className="sdl-dp-new text-muted"
                onClick={() => {
                  const id = `p${Date.now().toString(36)}`;
                  const next: DownloadProfile = {
                    id,
                    name: t(
                      "sdl.settings.providers.downloader.policies.action.new"
                    ),
                    builtin: false,
                    provider,
                    category: "",
                    downloadDir: "",
                    tags: "",
                    startNow: true,
                    sequential: false,
                    firstLast: false,
                    downloadOnly: true,
                    pathFrom: "",
                    pathTo: "",
                    probe: true,
                    groupIds: [],
                    tagIds: [],
                    sources: [],
                  };
                  setDraft((list) => [...list, next]);
                  setSelected(id);
                }}
              >
                ＋ {t("sdl.settings.providers.downloader.policies.action.new")}
              </button>
            </div>

            <div className="sdl-dp-editor">
              {!editorReady ? (
                <div className="sdl-dp-editor-loading">
                  <LoadingIndicator />
                </div>
              ) : current ? (
                <>
                  <div className="sdl-dialog-field">
                    <label>{t("sdl.provider.downloader.name")}</label>
                    <FormControl
                      className="input-control"
                      value={current.name}
                      disabled={current.builtin}
                      onChange={(event: Event) =>
                        update({
                          name: (event.target as HTMLInputElement).value,
                        })
                      }
                    />
                  </div>
                  {current.builtin ? null : (
                    <div className="sdl-dialog-field">
                      <label>{t("sdl.settings.general.source")}</label>
                      <MultiSelect
                        options={sourceOptions}
                        value={current.sources}
                        onChange={(next) => update({ sources: next })}
                        placeholder={t("sdl.provider.policy.pick", {
                          subject: t("sdl.general.sources"),
                        })}
                        excluded={takenByOther}
                        portalTarget={menuHost}
                      />
                    </div>
                  )}
                  <div className="sdl-dialog-field">
                    <label htmlFor="sdl-dp-download-only">
                      {t("sdl.settings.providers.general.downloadOnly")}
                    </label>
                    <div className="d-flex align-items-center">
                      <Switch
                        id="sdl-dp-download-only"
                        checked={current.downloadOnly}
                        onChange={(on) => update({ downloadOnly: on })}
                      />
                      <span className="text-muted ml-2">
                        {t("sdl.settings.providers.general.downloadOnlyHint")}
                      </span>
                    </div>
                  </div>
                  {categoryLocation ? (
                    <div className="sdl-dialog-field">
                      <label>
                        {t("sdl.provider.downloader.category", {
                          provider: providerName,
                        })}
                      </label>
                      <Select
                        value={current.category}
                        options={[
                          // No category is not a path: qBittorrent files the
                          // torrent under its default save path.
                          ["", t("native.none")],
                          ...categories.map(
                            (item) => [item.name, item.name] as [string, string]
                          ),
                        ]}
                        onChange={(value) => {
                          update({ category: value });
                          // The downloader path comes from the category, so a
                          // change is tested at once — if a Stash side is set
                          // and the path probe is on.
                          if (!skipProbe && pathsReady && current?.pathTo) {
                            runProbe(categoryPathFor(value));
                          }
                        }}
                      />
                    </div>
                  ) : (
                    <div className="sdl-dialog-field">
                      <label>{t("sdl.provider.downloader.downloadDir")}</label>
                      <FormControl
                        className="input-control"
                        value={current.downloadDir}
                        placeholder={t(
                          defaultPath
                            ? "sdl.settings.providers.downloader.policies.downloadDir.hintWithPath"
                            : "sdl.settings.providers.downloader.policies.downloadDir.hint",
                          { provider: providerName, path: defaultPath }
                        )}
                        onChange={(event: Event) => {
                          // Transmission cannot verify its own side, so a
                          // directory change only clears the old answer: the
                          // pair in front of the reader is now a new one.
                          update({
                            downloadDir: (event.target as HTMLInputElement)
                              .value,
                          });
                        }}
                      />
                    </div>
                  )}
                  <div className="sdl-dialog-field">
                    <label>
                      {t("sdl.provider.downloader.labels", {
                        provider: providerName,
                      })}
                    </label>
                    <FormControl
                      className="input-control"
                      value={current.tags}
                      placeholder={t(
                        "sdl.settings.providers.downloader.policies.tags.hint"
                      )}
                      onChange={(event: Event) =>
                        update({
                          tags: (event.target as HTMLInputElement).value,
                        })
                      }
                    />
                  </div>
                  <div className="sdl-dialog-field">
                    <label>{t("sdl.provider.downloader.previewFlags")}</label>
                    <div className="sdl-dp-toggles">
                      <label>
                        <Switch
                          id="sdl-dp-start"
                          checked={current.startNow}
                          onChange={(on) => update({ startNow: on })}
                        />
                        {t("sdl.provider.downloader.startNow")}
                      </label>
                      <label>
                        <Tip label={versionTip}>
                          <Switch
                            id="sdl-dp-seq"
                            checked={current.sequential}
                            disabled={!versionOk}
                            onChange={(on) => update({ sequential: on })}
                          />
                        </Tip>
                        {t("sdl.provider.downloader.sequential")}
                      </label>
                      {categoryLocation ? (
                        <label>
                          <Tip label={versionTip}>
                            <Switch
                              id="sdl-dp-first"
                              checked={current.firstLast}
                              disabled={!versionOk}
                              onChange={(on) => update({ firstLast: on })}
                            />
                          </Tip>
                          {t("sdl.provider.downloader.firstLast")}
                        </label>
                      ) : null}
                    </div>
                  </div>

                  {current.downloadOnly ? null : (
                    <>
                      <div className="sdl-dialog-field">
                        <label>{t("sdl.provider.policy.mapping")}</label>
                        <div className="sdl-dp-mapping">
                          <div className="sdl-dp-pair-inputs">
                            <FormControl
                              className="input-control"
                              value={mappingFrom}
                              placeholder="—"
                              readOnly
                            />
                            <span
                              className="text-muted sdl-arrow"
                              aria-hidden="true"
                            >
                              <Icon icon={faArrowRight} />
                            </span>
                            <FormControl
                              className="input-control"
                              value={current.pathTo}
                              placeholder="—"
                              readOnly
                            />
                          </div>
                          <div className="sdl-dp-mapping-controls">
                            {failureText ? (
                              <Tip label={failureText}>{stateBadge}</Tip>
                            ) : (
                              stateBadge
                            )}
                            {skipProbe ? null : (
                              <Button
                                variant="primary"
                                size="sm"
                                disabled={
                                  testing || !current.pathTo || !pathsReady
                                }
                                onClick={() => runProbe()}
                              >
                                {testing ? (
                                  <Spinner animation="border" size="sm" />
                                ) : (
                                  t("sdl.settings.general.connectionTest")
                                )}
                              </Button>
                            )}
                            {canProbe ? (
                              <ProbeToggle
                                probe={current.probe}
                                onChange={(probe) => update({ probe })}
                                onHelp={() => setProbeHelp(true)}
                              />
                            ) : null}
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setPicking(true)}
                            >
                              {t("sdl.settings.providers.general.browse")}
                            </Button>
                          </div>
                        </div>
                      </div>

                      <div className="sdl-dialog-field">
                        <label>
                          {t("sdl.provider.policy.addAfter", {
                            subject: t("native.groups"),
                          })}
                        </label>
                        <MultiSelect
                          options={groupOptions}
                          value={current.groupIds}
                          portalTarget={menuHost}
                          onChange={(next) => update({ groupIds: next })}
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
                          value={current.tagIds}
                          onChange={(next) => update({ tagIds: next })}
                          placeholder={t("sdl.provider.policy.pick", {
                            subject: t("native.tags"),
                          })}
                          portalTarget={menuHost}
                        />
                      </div>
                    </>
                  )}
                </>
              ) : null}
            </div>
          </div>
        </ModalBody>
        <ModalFooter>
          {current && !current.builtin ? (
            <Button
              variant="danger"
              className="mr-auto"
              onClick={() => {
                setDraft((list) =>
                  list.filter((profile) => profile.id !== current.id)
                );
                setSelected(draft[0]?.id ?? BUILTIN_ID);
              }}
            >
              {t("sdl.settings.providers.downloader.policies.action.delete")}
            </Button>
          ) : null}
          <Button variant="secondary" onClick={props.onClose}>
            {t("native.actions.cancel")}
          </Button>
          <Tip label={blockerText || undefined}>
            <Button
              variant="primary"
              disabled={!!blocker || !editorReady}
              onClick={() => {
                props.onSaveProfiles(draft);
                props.onClose();
              }}
            >
              {t("sdl.settings.providers.general.save")}
            </Button>
          </Tip>
        </ModalFooter>
      </Modal>
      {picking ? (
        <PathPicker
          start={current?.pathTo ?? ""}
          onPick={(path) => {
            update({ pathTo: path });
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      ) : null}
      <ProbeHelpDialog
        show={probeHelp}
        name={providerName}
        onClose={() => setProbeHelp(false)}
      />
    </>
  );
}
