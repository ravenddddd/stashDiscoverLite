// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * The download policies: a settings row that opens the editor.
 *
 * A policy is the qB category and flags, the downloader-path → library-path
 * mapping, and the Stash group and tags an import adds — all resolved before
 * a push and written onto the ledger row, so editing a policy never changes a
 * download already in flight. The built-in "default" is not stored here: it
 * mirrors the old per-provider mapping row above, and is what a source with
 * no policy falls back to.
 */
import { t, tn } from "@/lib/i18n";
import {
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
import { LoadingIndicator } from "@/native/LoadingIndicator";
import { MultiSelect, type MultiOption } from "@/ui/multi-select";
import { probeDownloadPath, type PathProbeResult } from "@/api/path-probe";
import { callGQL } from "@/api/stash";
import { downloaderCategories } from "@/api/catalog";
import { getStashBoxes } from "@/data/source-rows";
import {
  BUILTIN_ID,
  downloadProfiles,
  profileRecord,
  providerOf,
  storedDownloadProfiles,
  type DownloadProfile,
} from "@/config/download-profiles";
import { downloaderSpec } from "@/config/downloaders";
import { settingText, settingValue } from "@/config/settings-registry";
import { versionAtLeast } from "@/lib/versions";
import { PathPicker } from "../sources/path-picker";
import { resultText } from "../import/import-path";
import { Tip } from "@/ui/tip";
import { Setting } from "../fields/setting-section";
import { useSettingsForm } from "../sections/form";
import { Select, Switch } from "../sections/controls";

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

function copies(list: readonly DownloadProfile[]): DownloadProfile[] {
  return list.map((profile) => ({
    ...profile,
    tagIds: [...profile.tagIds],
    sources: [...profile.sources],
  }));
}

export function DownloadPoliciesSetting(): unknown {
  const { settings, loaded, save } = useSettingsForm();
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Setting
        heading={t("sdl.settings.providers.downloader.policies")}
        sub={t("sdl.settings.providers.downloader.policies.hint")}
      >
        <Button
          variant="secondary"
          disabled={!loaded}
          onClick={() => setOpen(true)}
        >
          {t("sdl.settings.providers.downloader.policies.action.edit")}
        </Button>
      </Setting>
      {open ? (
        <DownloadPoliciesDialog
          settings={settings}
          onClose={() => setOpen(false)}
          onSaveProfiles={(list) => {
            // The dialog edits one downloader's policies; the other side's
            // records are carried through untouched.
            const provider = providerOf(settings);
            const others = storedDownloadProfiles(settings).filter(
              (profile) => profile.provider !== provider
            );
            save(
              "downloadProfiles",
              JSON.stringify([...others, ...list].map(profileRecord))
            );
          }}
        />
      ) : null}
    </>
  );
}

function DownloadPoliciesDialog(props: {
  settings: Record<string, unknown> | null;
  onClose(): void;
  onSaveProfiles(list: DownloadProfile[]): void;
}): unknown {
  const [draft, setDraft] = React.useState<DownloadProfile[]>(() =>
    copies(downloadProfiles(props.settings))
  );
  // What the policies were when the dialog opened. "Saved" means the pair on
  // screen is still that pair; editing it in this session makes it untested.
  const [baseline] = React.useState<DownloadProfile[]>(() =>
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
  // The test's explanation, shown before it runs. qB writes a marker and
  // offers to connect without the test when Stash cannot write; Transmission
  // has no listing call, so its dialog only asks to save the pair unverified.
  const [asking, setAsking] = React.useState(false);
  // The pane is where the picker menus belong: with a target they are
  // fixed-positioned inside the dialog instead of scrolling the page behind.
  const [menuHost, setMenuHost] = React.useState<HTMLDivElement | null>(null);
  const [probe, setProbe] = React.useState<PathProbeResult | null>(null);
  const [testing, setTesting] = React.useState(false);
  const provider = String(settingValue(props.settings, "downloaderType") ?? "")
    .trim()
    .toLowerCase();
  const spec = downloaderSpec(provider);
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
        // A test made while the list was loading used the default path; its
        // answer says nothing about the category now on screen.
        setProbe(null);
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

  const update = (patch: Partial<DownloadProfile>): void => {
    if (!current) return;
    setDraft((list) =>
      list.map((profile) =>
        profile.id === current.id ? { ...profile, ...patch } : profile
      )
    );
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
  const mappingFrom = categoryLocation
    ? categoryPathFor(current?.category ?? "")
    : current?.downloadDir || defaultPath;

  // A stored profile is "saved" only while the mapping on screen is still the
  // one it opened with: the path source (category or directory), the Stash
  // side, and — once the category list has answered — the downloader path it
  // resolves to. Reverting to the stored values restores the state; a pair
  // with one side empty is not a mapping and stays untested.
  const savedCurrent = baseline.find((profile) => profile.id === current?.id);
  const savedPair =
    savedCurrent?.pathFrom && savedCurrent.pathTo
      ? { from: savedCurrent.pathFrom, to: savedCurrent.pathTo }
      : null;
  const selectorChanged = categoryLocation
    ? (current?.category ?? "") !== (savedCurrent?.category ?? "")
    : (current?.downloadDir ?? "") !== (savedCurrent?.downloadDir ?? "");
  const pairChanged =
    !savedPair ||
    selectorChanged ||
    (current?.pathTo ?? "") !== savedPair.to ||
    (categoriesRead && mappingFrom !== savedPair.from);
  const usingSavedMapping = !!savedPair && !pairChanged;

  // A fresh probe for the pair on screen wins over the saved state: an
  // explicit failure must not look savable. The saved state only answers when
  // there is no answer for this pair in the session.
  const tested: PathProbeResult | null =
    probe ??
    (usingSavedMapping
      ? { ok: true, tested: spec?.caps.listDirectory === true }
      : null);
  // A pair can pass the marker test and still be unusable: a folder outside
  // every library path is visible to both sides but the scan would find
  // nothing there. That warning is a failure for the row.
  const notScannable =
    tested?.ok === true && tested.warning === "not_in_library";
  const failed = tested !== null && (!tested.ok || notScannable);
  // The failure's sentence is the badge's hint: the same wording the import
  // path setting uses, so one probe reads the same in both places.
  const failureText = failed ? (resultText(tested)?.text ?? "") : "";

  /**
   * Tests the pair. Taking the downloader path as an argument lets a category
   * or directory change test the new path before the state update lands.
   */
  const runProbe = (
    downloaderPath = mappingFrom,
    stashPath = current?.pathTo ?? "",
    // Only Transmission asks for this: it has no listing call to read the
    // marker back with, so the pair is saved unverified after a confirmation.
    skipTest = false
  ): void => {
    if (!stashPath || !pathsReady) return;
    setTesting(true);
    setProbe(null);
    probeDownloadPath(stashPath, { downloaderPath, skipTest })
      .then((result) => {
        setProbe(result);
        if (result.ok && result.downloader_path && result.stash_path) {
          update({
            pathFrom: result.downloader_path,
            pathTo: result.stash_path,
          });
        }
      })
      .catch((error: unknown) =>
        setProbe({ error: "failed", detail: String(error) })
      )
      .finally(() => setTesting(false));
  };

  // A download-only policy saves freely: it never imports. An importing one
  // needs a verified pair — a half-set or failed mapping stores an import that
  // cannot work.
  const mappingReady =
    current?.downloadOnly === true || (tested?.ok === true && !notScannable);

  const stateBadge = (
    <span
      className={
        failed
          ? "badge bg-danger"
          : tested?.ok
            ? "badge bg-success"
            : "badge bg-secondary"
      }
      aria-label={failureText || undefined}
    >
      {failed
        ? t("sdl.settings.providers.general.check.fail")
        : tested?.ok
          ? t("sdl.settings.providers.general.check.ok")
          : t("sdl.settings.providers.general.statusUntested")}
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
        <ModalHeader closeButton closeLabel={tn("actions.close")}>
          <ModalTitle>
            {t("sdl.settings.providers.downloader.policies.title", {
              provider: providerName,
            })}
          </ModalTitle>
        </ModalHeader>
        <ModalBody>
          <div className="sdl-dp-pane" ref={setMenuHost}>
            <div className="sdl-dp-list">
              {draft.map((profile) => (
                <button
                  type="button"
                  key={profile.id}
                  className={
                    profile.id === current?.id
                      ? "sdl-dp-item sdl-dp-on"
                      : "sdl-dp-item"
                  }
                  onClick={() => {
                    setSelected(profile.id);
                    setProbe(null);
                  }}
                >
                  <span>
                    {profile.builtin ? tn("actions.use_default") : profile.name}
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
                className="sdl-dp-new"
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
                    groupIds: [],
                    tagIds: [],
                    sources: [],
                  };
                  setDraft((list) => [...list, next]);
                  setSelected(id);
                  setProbe(null);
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
                    <label>{t("sdl.provider.downloader.mode")}</label>
                    <div className="sdl-dp-toggles">
                      <label>
                        <Switch
                          id="sdl-dp-download-only"
                          checked={current.downloadOnly}
                          onChange={(on) => update({ downloadOnly: on })}
                        />
                        {t("sdl.provider.downloader.downloadOnly")}
                      </label>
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
                          ["", tn("none")],
                          ...categories.map(
                            (item) => [item.name, item.name] as [string, string]
                          ),
                        ]}
                        onChange={(value) => {
                          update({ category: value });
                          // The downloader path comes from the category, so a
                          // change is tested at once — if a Stash side is set.
                          if (pathsReady && current?.pathTo) {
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
                          setProbe(null);
                        }}
                      />
                    </div>
                  )}
                  <div className="sdl-dialog-field">
                    <label>
                      {spec?.labelField === "labels"
                        ? t("sdl.provider.downloader.labels", {
                            provider: providerName,
                          })
                        : tn("tags")}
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
                            <span className="text-muted">→</span>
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
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={
                                testing || !current.pathTo || !pathsReady
                              }
                              onClick={() => setAsking(true)}
                            >
                              {testing ? (
                                <Spinner animation="border" size="sm" />
                              ) : (
                                t("sdl.settings.general.connectionTest")
                              )}
                            </Button>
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
                            subject: tn("groups"),
                          })}
                        </label>
                        <MultiSelect
                          options={groupOptions}
                          value={current.groupIds}
                          portalTarget={menuHost}
                          onChange={(next) => update({ groupIds: next })}
                          placeholder={t("sdl.provider.policy.pick", {
                            subject: tn("groups"),
                          })}
                        />
                      </div>
                      <div className="sdl-dialog-field">
                        <label>
                          {t("sdl.provider.policy.addAfter", {
                            subject: tn("tags"),
                          })}
                        </label>
                        <MultiSelect
                          options={tagOptions}
                          value={current.tagIds}
                          onChange={(next) => update({ tagIds: next })}
                          placeholder={t("sdl.provider.policy.pick", {
                            subject: tn("tags"),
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
            {tn("actions.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={!mappingReady || !editorReady}
            title={
              mappingReady
                ? undefined
                : t("sdl.settings.providers.downloader.policies.saveNeedsTest")
            }
            onClick={() => {
              props.onSaveProfiles(draft);
              props.onClose();
            }}
          >
            {t("sdl.settings.providers.general.save")}
          </Button>
        </ModalFooter>
      </Modal>
      {picking ? (
        <PathPicker
          start={current?.pathTo ?? ""}
          onPick={(path) => {
            update({ pathTo: path });
            setProbe(null);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      ) : null}
      {asking ? (
        <Modal
          show
          onHide={() => setAsking(false)}
          centered
          className="sdl-download-policies sdl-path-test"
        >
          <ModalHeader
            closeButton
            closeLabel={tn("actions.close")}
            onHide={() => setAsking(false)}
          >
            <ModalTitle>
              {t("sdl.settings.providers.downloader.policies.path.testTitle")}
            </ModalTitle>
          </ModalHeader>
          <ModalBody>
            <p>
              {t("sdl.settings.providers.downloader.policies.path.testNote", {
                name: providerName,
              })}
            </p>
          </ModalBody>
          <ModalFooter>
            <Button variant="secondary" onClick={() => setAsking(false)}>
              {tn("actions.cancel")}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setAsking(false);
                runProbe(mappingFrom, current?.pathTo ?? "", true);
              }}
            >
              {t("sdl.settings.providers.downloader.policies.path.testSkip")}
            </Button>
            {/* A provider with no directory listing has nothing to read the
                marker back with, so the unverified pair is the only way out. */}
            {spec?.caps.listDirectory ? (
              <Button
                variant="primary"
                onClick={() => {
                  setAsking(false);
                  runProbe();
                }}
              >
                {t("sdl.settings.general.connectionTest")}
              </Button>
            ) : null}
          </ModalFooter>
        </Modal>
      ) : null}
    </>
  );
}
