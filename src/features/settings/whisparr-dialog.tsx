// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The Whisparr editor: connection, quality, root mappings and import actions.
 *
 * Every root the plugin adds a movie to needs the path Stash knows it by, so
 * the dialog lists one mapping per Whisparr root folder. The first mapping is
 * the default a push uses; dragging reorders them. The connection check is the
 * save gate: any field that changes what it verifies marks the answer stale,
 * while the import actions (group and Stash tags) do not — they never reach
 * Whisparr until an import runs.
 */
import Sortable from "sortablejs";
import { callGQL } from "@/api/stash";
import { pluginErrorMessage } from "@/api/plugin-op";
import { whisparrCheck, type WhisparrCheck } from "@/api/whisparr";
import {
  whisparrCheckTip,
  whisparrMovieTagIds,
  whisparrRoots,
  whisparrStashTagIds,
  type WhisparrRoot,
} from "@/config/whisparr";
import { settingText } from "@/config/settings-registry";
import { t } from "@/lib/i18n";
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
import { MultiSelect, type MultiOption } from "@/ui/multi-select";
import { Tip } from "@/ui/tip";
import { PathPicker } from "./sources/path-picker";
import { Select } from "./sections/controls";
import { toastWhisparrFailure } from "./whisparr-toast";

interface GroupRow {
  id: string;
  name: string;
  date?: string | null;
  front_image_path?: string | null;
  studio?: { name?: string } | null;
}

/** A draft row needs a stable key for React while Sortable moves the nodes. */
interface DraftRoot extends WhisparrRoot {
  key: string;
}

const GROUPS_QUERY =
  "query{findGroups(filter:{per_page:-1}){groups{id name date front_image_path studio{name}}}}";
const TAGS_QUERY = "query{findTags(filter:{per_page:-1}){tags{id name}}}";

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
  const nextKey = React.useRef(0);
  const seed = (list: WhisparrRoot[]): DraftRoot[] =>
    list.map((entry) => ({ ...entry, key: `r${nextKey.current++}` }));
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
  const [check, setCheck] = React.useState<WhisparrCheck | null>(null);
  const [testing, setTesting] = React.useState(false);
  const [checkedKey, setCheckedKey] = React.useState("");
  const [groups, setGroups] = React.useState<GroupRow[]>([]);
  const [tags, setTags] = React.useState<GroupRow[]>([]);
  const [picking, setPicking] = React.useState<number | null>(null);
  const [menuHost, setMenuHost] = React.useState<HTMLDivElement | null>(null);
  const hostRef = React.useRef<HTMLDivElement | null>(null);
  const rootsRef = React.useRef(roots);
  rootsRef.current = roots;

  const plainRoots = roots.map(({ root, stashPath }) => ({ root, stashPath }));
  const draftKey = JSON.stringify({
    url: url.trim(),
    apiKey: apiKey.trim(),
    profileId,
    roots: plainRoots,
  });
  const inputRef = React.useRef({
    url: url.trim(),
    apiKey: apiKey.trim(),
    profileId,
    roots: plainRoots,
  });
  inputRef.current = {
    url: url.trim(),
    apiKey: apiKey.trim(),
    profileId,
    roots: plainRoots,
  };
  const keyRef = React.useRef(draftKey);
  keyRef.current = draftKey;

  const run = React.useCallback((manual = false): Promise<WhisparrCheck> => {
    const current = inputRef.current;
    const key = keyRef.current;
    setTesting(true);
    return whisparrCheck({
      url: current.url,
      apiKey: current.apiKey,
      qualityProfileId: current.profileId,
      roots: current.roots,
    })
      .then((result) => {
        setCheck(result);
        setCheckedKey(key);
        toastWhisparrFailure(result, key, manual);
        return result;
      })
      .catch((error: unknown) => {
        const failure: WhisparrCheck = {
          state: "fail",
          detail: pluginErrorMessage(error),
        };
        setCheck(failure);
        setCheckedKey(key);
        toastWhisparrFailure(failure, key, manual);
        return failure;
      })
      .finally(() => setTesting(false));
  }, []);

  // One automatic check when the dialog opens, for the select options and the
  // badge. Edits after that are marked stale; only the button re-runs it. An
  // empty endpoint is not a failed test — there is simply nothing to ask yet.
  React.useEffect(() => {
    const current = inputRef.current;
    if (!current.url || !current.apiKey) return;
    void run();
  }, [run]);

  React.useEffect(() => {
    let live = true;
    callGQL<{ findGroups?: { groups?: GroupRow[] } }>(GROUPS_QUERY)
      .then((data) => {
        if (live) setGroups(data?.findGroups?.groups ?? []);
      })
      .catch(() => undefined);
    callGQL<{ findTags?: { tags?: GroupRow[] } }>(TAGS_QUERY)
      .then((data) => {
        if (live) setTags(data?.findTags?.tags ?? []);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const profiles = Array.isArray(check?.quality_profiles)
    ? check.quality_profiles
    : [];
  const rootOptions = Array.isArray(check?.root_folders)
    ? check.root_folders
    : [];
  const whisparrTags = Array.isArray(check?.tags) ? check.tags : [];
  const stale = checkedKey !== draftKey;
  const complete =
    !!profileId &&
    roots.length > 0 &&
    roots.every((entry) => entry.root && entry.stashPath.trim());
  const canSave = !testing && !stale && check?.state === "ok" && complete;
  const tip = testing ? "" : whisparrCheckTip(check, stale);

  const badge = testing
    ? { variant: "info", text: t("dp.settings.checkChecking") }
    : !check
      ? { variant: "secondary", text: t("dp.settings.whisparrStatusUntested") }
      : stale
        ? { variant: "warning", text: t("dp.settings.whisparrStatusUntested") }
        : check.state === "ok"
          ? { variant: "success", text: t("dp.settings.whisparrStatusOk") }
          : { variant: "danger", text: t("dp.settings.checkFail") };

  const profileOptions = withPlaceholder(
    profiles.map((entry) => [String(entry.id), entry.name || String(entry.id)]),
    profileId,
    t("dp.settings.whisparrChoose")
  );

  const movieTagOptions: MultiOption[] = whisparrTags.map((entry) => ({
    id: String(entry.id),
    name: entry.label,
  }));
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
    return [["", t("dp.settings.whisparrChoose")], ...options];
  };

  const unusedRoot = rootOptions.find(
    (entry) => entry.path && !roots.some((root) => root.root === entry.path)
  );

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
  }, []);

  return (
    <>
      <Modal
        show
        onHide={props.onClose}
        size="lg"
        centered
        className="sdl-whisparr-dialog"
      >
        <ModalHeader closeButton closeLabel={t("dp.download.close")}>
          <ModalTitle>{t("dp.settings.whisparr")}</ModalTitle>
        </ModalHeader>
        <ModalBody>
          <div ref={setMenuHost} className="sdl-dialog-form">
            <div className="sdl-dialog-field">
              <label htmlFor="sdl-wr-url">{t("dp.settings.whisparrUrl")}</label>
              <FormControl
                id="sdl-wr-url"
                className="input-control"
                value={url}
                onChange={(event: Event) =>
                  setUrl((event.target as HTMLInputElement).value)
                }
              />
            </div>
            <div className="sdl-dialog-field">
              <label htmlFor="sdl-wr-key">{t("dp.settings.whisparrKey")}</label>
              <FormControl
                id="sdl-wr-key"
                className="input-control"
                type="password"
                value={apiKey}
                onChange={(event: Event) =>
                  setApiKey((event.target as HTMLInputElement).value)
                }
              />
            </div>
            <div className="sdl-dialog-field">
              <label>{t("dp.settings.whisparrProfile")}</label>
              <Select
                value={profileId}
                options={profileOptions}
                onChange={setProfileId}
              />
            </div>
            <div className="sdl-dialog-field">
              <label>{t("dp.settings.whisparrMovieTags")}</label>
              <MultiSelect
                options={movieTagOptions}
                value={movieTags}
                onChange={setMovieTags}
                placeholder={t("dp.download.tagsPick")}
                portalTarget={menuHost}
              />
            </div>

            <div className="sdl-dialog-section">
              <div className="sdl-dialog-section-head">
                <span>{t("dp.settings.whisparrRoot")}</span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!unusedRoot}
                  onClick={() => {
                    if (!unusedRoot) return;
                    setRoots((list) => [
                      ...list,
                      {
                        root: unusedRoot.path,
                        stashPath: "",
                        key: `r${nextKey.current++}`,
                      },
                    ]);
                  }}
                >
                  {t("dp.settings.whisparrAddRoot")}
                </Button>
              </div>
              <div className="sdl-dialog-rows" ref={hostRef}>
                {roots.map((entry, index) => (
                  <div key={entry.key} className="sdl-dialog-row">
                    <span
                      className="sdl-source-grip"
                      aria-hidden="true"
                      title={t("dp.settings.whisparrRoot")}
                    >
                      ⠿
                    </span>
                    <FormControl
                      as="select"
                      className="input-control"
                      value={entry.root}
                      onChange={(event: Event) =>
                        updateRoot(index, {
                          root: (event.target as HTMLSelectElement).value,
                        })
                      }
                    >
                      {optionsForRoot(index).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </FormControl>
                    <span className="text-muted">→</span>
                    <FormControl
                      className="input-control"
                      value={entry.stashPath}
                      placeholder={t("dp.settings.whisparrMapping")}
                      readOnly
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setPicking(index)}
                    >
                      {t("dp.download.mappingBrowse")}
                    </Button>
                    <span className="sdl-dialog-default">
                      {index === 0 ? (
                        <Badge variant="primary">
                          {t("dp.settings.whisparrDefaultTag")}
                        </Badge>
                      ) : null}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      title={t("dp.settings.whisparrRemove")}
                      aria-label={t("dp.settings.whisparrRemove")}
                      onClick={() =>
                        setRoots((list) =>
                          list.filter((_entry, at) => at !== index)
                        )
                      }
                    >
                      ×
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            <div className="sdl-dialog-field">
              <label>{t("dp.download.group")}</label>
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
                placeholder={t("dp.download.groupPick")}
              />
            </div>
            <div className="sdl-dialog-field">
              <label>{t("dp.download.importTags")}</label>
              <MultiSelect
                options={tagOptions}
                value={stashTags}
                onChange={setStashTags}
                placeholder={t("dp.download.tagsPick")}
                portalTarget={menuHost}
              />
            </div>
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
              disabled={testing}
              onClick={() => void run(true)}
            >
              {testing ? (
                <Spinner animation="border" size="sm" />
              ) : (
                t("dp.settings.checkNow")
              )}
            </Button>
          </span>
          <Button variant="secondary" onClick={props.onClose}>
            {t("dp.download.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={!canSave}
            title={canSave ? undefined : t("dp.settings.whisparrSaveNeedsTest")}
            onClick={() => {
              props.onSave({
                whisparrUrl: url.trim(),
                whisparrApiKey: apiKey.trim(),
                whisparrQualityProfileId: profileId,
                whisparrRoots: JSON.stringify(
                  roots.map((entry) => ({
                    root: entry.root,
                    stashPath: entry.stashPath.trim(),
                  }))
                ),
                whisparrMovieTagIds: JSON.stringify(movieTags),
                whisparrGroupId: groupId,
                whisparrGroupName: groupName,
                whisparrTagIds: JSON.stringify(stashTags),
              });
            }}
          >
            {t("dp.download.save")}
          </Button>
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
    </>
  );
}
