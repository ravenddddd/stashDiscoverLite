// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The import's view of Stash's Identify options.
 *
 * The native Taggers dialog cannot be rendered from a plugin (it is not on
 * `PluginApi`), so this mirrors the half of it that applies to an import:
 * performer genders, the cover and organized switches, and the per-field
 * strategy table. It reads and writes Stash's own
 * `configuration.defaults.identify`, so the Taggers and the import always
 * agree.
 *
 * Stash keeps two layers there: the defaults, and one sparse override list
 * per stash-box source. A source's unset (null) option means "inherit the
 * default", exactly as the native dialog's tri-state controls do. The dialog
 * here shows the defaults under one tab and each configured stash-box under
 * its own; the entry for a source is only created when it is edited, because
 * an entry in that list is also a source the Identify task runs.
 *
 * The import searches for no match, so the dialog's match-related options
 * (skip rules, query method) have no meaning here and are not shown; they are
 * carried through untouched on save.
 */
import { callGQL } from "@/api/stash";
import { t, tn } from "@/lib/i18n";
import {
  Button,
  FormCheck,
  FormControl,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  Spinner,
  Table,
} from "@/native/stash";
import { React } from "@/ui/react";
import { toast } from "@/ui/toast";

type Strategy = "MERGE" | "OVERWRITE" | "IGNORE";

interface FieldOption {
  field: string;
  strategy?: Strategy | null;
  createMissing?: boolean | null;
}

/** One layer's options as Stash stores them; null means unset/inherited. */
interface RawOptions {
  fieldOptions?: FieldOption[] | null;
  performerGenders?: string[] | null;
  setCoverImage?: boolean | null;
  setOrganized?: boolean | null;
  [key: string]: unknown;
}

interface SavedSource {
  source?: {
    stash_box_endpoint?: string | null;
    stash_box_index?: number | null;
    scraper_id?: string | null;
  } | null;
  options?: RawOptions | null;
}

interface IdentifyConfig {
  sources?: SavedSource[] | null;
  options?: RawOptions | null;
}

interface StashBox {
  name?: string | null;
  endpoint?: string | null;
}

/** What the dialog edits, with Stash's dialog defaults filled in. */
interface IdentifyOptions extends RawOptions {
  fieldOptions: FieldOption[];
  performerGenders: string[];
  setCoverImage: boolean;
  setOrganized: boolean;
}

interface BoxTab {
  endpoint: string;
  name: string;
}

interface EditorState {
  global: IdentifyOptions;
  boxes: BoxTab[];
  /** Saved per-source options, keyed by endpoint; sparse. */
  sources: Record<string, RawOptions>;
  /** Endpoints that already have an entry in Stash's source list. */
  existing: string[];
  /** Endpoints the reader touched; only these are written back. */
  dirty: string[];
}

/** The scene fields Stash's tagger offers, in its order. */
const FIELDS = [
  "title",
  "code",
  "date",
  "production_date",
  "director",
  "details",
  "url",
  "studio",
  "performers",
  "tags",
  "stash_ids",
] as const;

/** The fields whose missing entities can be created. */
const CREATE_MISSING = new Set(["studio", "performers", "tags"]);
/** Field labels: Stash's own catalog first, then ours as the fallback. */
const FIELD_WORDS: Record<string, { id: string; fallback: string }> = {
  title: { id: "title", fallback: "Title" },
  code: { id: "scene_code", fallback: "Code" },
  date: { id: "date", fallback: "Date" },
  production_date: { id: "production_date", fallback: "Production date" },
  director: { id: "director", fallback: "Director" },
  details: { id: "details", fallback: "Details" },
  url: { id: "url", fallback: "URL" },
  studio: { id: "studio_and_parent", fallback: "Studio and parent" },
  performers: { id: "performers", fallback: "Performers" },
  tags: { id: "tags", fallback: "Tags" },
  stash_ids: { id: "stash_ids", fallback: "Stash IDs" },
};
// Two labels have no Stash message; ours has to be read when it is drawn,
// because the catalog is chosen after this module loads.
const LAZY_FIELD_WORDS: Record<string, string> = {
  production_date: "dp.identify.field.production_date",
  stash_ids: "dp.identify.field.stash_ids",
};
const GENDERS = [
  "FEMALE",
  "MALE",
  "TRANSGENDER_FEMALE",
  "TRANSGENDER_MALE",
  "INTERSEX",
  "NON_BINARY",
] as const;
const GENDER_WORDS: Record<string, string> = {
  FEMALE: "Female",
  MALE: "Male",
  TRANSGENDER_FEMALE: "Transgender female",
  TRANSGENDER_MALE: "Transgender male",
  INTERSEX: "Intersex",
  NON_BINARY: "Non-binary",
};
/** Stash's own dialog defaults, used until the reader saves a choice. */
const DEFAULT_STRATEGY: Record<string, Strategy> = { title: "OVERWRITE" };
const STRATEGY_WORDS: Record<Strategy, string> = {
  MERGE: "Merge",
  OVERWRITE: "Overwrite",
  IGNORE: "Skip",
};
const STRATEGIES: Strategy[] = ["MERGE", "OVERWRITE", "IGNORE"];

// The same set of option fields is read for the defaults and for every
// source, so nothing the reader configured elsewhere is lost on save.
const OPTION_FIELDS =
  "fieldOptions{field strategy createMissing} performerGenders " +
  "setCoverImage setOrganized includeMalePerformers skipMultipleMatches " +
  "skipMultipleMatchTag skipSingleNamePerformers skipSingleNamePerformerTag";
const READ_QUERY =
  "query{configuration{general{stashBoxes{name endpoint}}" +
  " defaults{identify{" +
  "sources{source{stash_box_endpoint stash_box_index scraper_id} options{" +
  OPTION_FIELDS +
  "}} options{" +
  OPTION_FIELDS +
  "}}}}}";

/** A word from Stash's catalog, or the English fallback. */
function nativeWord(id: string, fallback: string): string {
  const text = tn(id);
  return text && text !== id ? text : fallback;
}

/** An endpoint as a comparison key: no case, no trailing slash. */
function endpointKey(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\/+$/, "");
}

/** The options the dialog shows, with Stash's dialog defaults filled in. */
function normalise(options: RawOptions | null | undefined): IdentifyOptions {
  const saved = options ?? {};
  const byField = new Map<string, FieldOption>();
  for (const entry of saved.fieldOptions ?? []) {
    if (entry?.field) byField.set(entry.field, entry);
  }
  const fieldOptions = FIELDS.map((field) => {
    const entry = byField.get(field);
    return {
      field,
      strategy: entry?.strategy ?? DEFAULT_STRATEGY[field] ?? "MERGE",
      createMissing: CREATE_MISSING.has(field)
        ? entry?.createMissing !== false
        : undefined,
    };
  });
  return {
    ...saved,
    fieldOptions,
    performerGenders: saved.performerGenders?.length
      ? [...saved.performerGenders]
      : [...GENDERS],
    setCoverImage: saved.setCoverImage !== false,
    setOrganized: saved.setOrganized === true,
  };
}

interface Loaded {
  config: IdentifyConfig;
  boxes: StashBox[];
}

/** Reads the saved Identify defaults, the sources and the stash-box list. */
async function readConfig(): Promise<Loaded> {
  const data = await callGQL<{
    configuration?: {
      general?: { stashBoxes?: StashBox[] | null };
      defaults?: { identify?: IdentifyConfig | null };
    };
  }>(READ_QUERY);
  const configuration = data?.configuration ?? {};
  return {
    config: configuration.defaults?.identify ?? {},
    boxes: configuration.general?.stashBoxes ?? [],
  };
}

/** One saved source, in the mutation's input shape. */
function sourceInput(entry: unknown): Record<string, unknown> {
  const saved = (entry ?? {}) as SavedSource;
  const source: Record<string, unknown> = {};
  if (saved.source?.stash_box_endpoint) {
    source.stash_box_endpoint = saved.source.stash_box_endpoint;
  }
  if (saved.source?.scraper_id) {
    source.scraper_id = saved.source.scraper_id;
  }
  if (typeof saved.source?.stash_box_index === "number") {
    source.stash_box_index = saved.source.stash_box_index;
  }
  return { source, options: saved.options ?? undefined };
}

function entryEndpoint(entry: { source?: unknown }): string {
  const source = (entry.source ?? {}) as {
    stash_box_endpoint?: string | null;
  };
  return endpointKey(source.stash_box_endpoint);
}

/** A sparse field list: only the rows the reader actually set. */
function sparseFields(options: RawOptions): FieldOption[] {
  return (options.fieldOptions ?? [])
    .filter((entry) => entry?.field && entry.strategy)
    .map((entry) => {
      const out: FieldOption = {
        field: entry.field,
        strategy: entry.strategy,
      };
      if (entry.createMissing != null) out.createMissing = entry.createMissing;
      return out;
    });
}

/**
 * The stored options with this layer's managed keys applied.
 *
 * An unset key is removed rather than written as null so the result matches
 * what Stash's own dialog stores; unknown keys (the match-related options we
 * do not show) survive.
 */
function applyManaged(
  base: RawOptions | null | undefined,
  options: RawOptions
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(base ?? {}) };
  const set = (key: string, value: unknown): void => {
    if (value == null) delete out[key];
    else out[key] = value;
  };
  const fields = sparseFields(options);
  set("fieldOptions", fields.length ? fields : null);
  set("performerGenders", options.performerGenders);
  set("setCoverImage", options.setCoverImage);
  set("setOrganized", options.setOrganized);
  return out;
}

/** Whether a layer sets anything the dialog manages. */
function setsAnything(options: RawOptions): boolean {
  return (
    sparseFields(options).length > 0 ||
    options.performerGenders != null ||
    options.setCoverImage != null ||
    options.setOrganized != null
  );
}

interface SourceEdit {
  endpoint: string;
  options: RawOptions;
}

async function writeIdentify(
  options: IdentifyOptions,
  edits: SourceEdit[]
): Promise<void> {
  // Read-modify-write: `configureDefaults` replaces the whole identify
  // object, and `sources` is required, so the current list has to travel.
  const loaded = await readConfig();
  const fresh = loaded.config;
  const sources = (fresh.sources ?? []).map(sourceInput);
  for (const edit of edits) {
    const index = sources.findIndex(
      (entry) => entryEndpoint(entry) === edit.endpoint
    );
    if (index === -1) {
      sources.push({
        source: { stash_box_endpoint: edit.endpoint },
        options: applyManaged(undefined, edit.options),
      });
    } else {
      const entry = sources[index];
      if (!entry) continue;
      sources[index] = {
        ...entry,
        options: applyManaged(
          entry.options as RawOptions | null | undefined,
          edit.options
        ),
      };
    }
  }
  await callGQL(
    "mutation($input:ConfigDefaultSettingsInput!)" +
      "{configureDefaults(input:$input)}",
    {
      input: {
        identify: {
          sources,
          options: {
            ...(fresh.options ?? {}),
            fieldOptions: sparseFields(options),
            performerGenders: options.performerGenders,
            setCoverImage: options.setCoverImage,
            setOrganized: options.setOrganized,
          },
        },
      },
    }
  );
}

function Select(props: {
  value: string;
  options: Array<[string, string]>;
  disabled?: boolean;
  id?: string;
  onChange: (value: string) => void;
}): unknown {
  return (
    <FormControl
      id={props.id}
      className="input-control sdl-identify-strategy"
      as="select"
      value={props.value}
      disabled={props.disabled}
      onChange={(event: Event) => {
        props.onChange((event.target as HTMLSelectElement).value);
      }}
    >
      {props.options.map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </FormControl>
  );
}

/** The options editor, as a modal. */
export function IdentifyOptionsDialog(props: { onClose(): void }): unknown {
  const [state, setState] = React.useState<EditorState | null>(null);
  const [mode, setMode] = React.useState("");
  const [failed, setFailed] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  const load = React.useCallback((): void => {
    setFailed(false);
    setState(null);
    setMode("");
    readConfig()
      .then((loaded) => {
        const sources: Record<string, RawOptions> = {};
        const existing: string[] = [];
        for (const entry of loaded.config.sources ?? []) {
          const endpoint = entryEndpoint(entry);
          if (!endpoint) continue;
          existing.push(endpoint);
          sources[endpoint] = entry.options ?? {};
        }
        setState({
          global: normalise(loaded.config.options),
          boxes: (loaded.boxes ?? [])
            .map((box) => ({
              endpoint: endpointKey(box.endpoint),
              name: String(box.name || box.endpoint || "").trim(),
            }))
            .filter((box) => box.endpoint),
          sources,
          existing,
          dirty: [],
        });
      })
      .catch(() => setFailed(true));
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  const patchGlobal = (values: Partial<IdentifyOptions>): void => {
    setState((current) =>
      current
        ? { ...current, global: { ...current.global, ...values } }
        : current
    );
  };

  const setStrategy = (field: string, strategy: Strategy): void => {
    setState((current) => {
      if (!current) return current;
      const fieldOptions = current.global.fieldOptions.map((entry) =>
        entry.field === field ? { ...entry, strategy } : entry
      );
      return { ...current, global: { ...current.global, fieldOptions } };
    });
  };

  const setCreateMissing = (field: string, on: boolean): void => {
    setState((current) => {
      if (!current) return current;
      const fieldOptions = current.global.fieldOptions.map((entry) =>
        entry.field === field ? { ...entry, createMissing: on } : entry
      );
      return { ...current, global: { ...current.global, fieldOptions } };
    });
  };

  const toggleGender = (gender: string): void => {
    const current = state?.global.performerGenders ?? [];
    const next = current.includes(gender)
      ? current.filter((entry) => entry !== gender)
      : [...current, gender];
    patchGlobal({ performerGenders: next });
  };

  /** One source's options, with the reader's change and the box marked dirty. */
  const patchSource = (
    endpoint: string,
    change: (options: RawOptions) => RawOptions
  ): void => {
    setState((current) => {
      if (!current) return current;
      const next = change(current.sources[endpoint] ?? {});
      return {
        ...current,
        sources: { ...current.sources, [endpoint]: next },
        dirty: current.dirty.includes(endpoint)
          ? current.dirty
          : [...current.dirty, endpoint],
      };
    });
  };

  const setSourceStrategy = (
    endpoint: string,
    field: string,
    strategy: Strategy | null
  ): void => {
    patchSource(endpoint, (options) => {
      const others = (options.fieldOptions ?? []).filter(
        (entry) => entry.field !== field
      );
      if (!strategy) return { ...options, fieldOptions: others };
      const previous = (options.fieldOptions ?? []).find(
        (entry) => entry.field === field
      );
      const entry: FieldOption = { field, strategy };
      if (previous?.createMissing != null) {
        entry.createMissing = previous.createMissing;
      }
      return { ...options, fieldOptions: [...others, entry] };
    });
  };

  const setSourceCreateMissing = (
    endpoint: string,
    field: string,
    value: boolean | null
  ): void => {
    patchSource(endpoint, (options) => {
      const entries = options.fieldOptions ?? [];
      const previous = entries.find((entry) => entry.field === field);
      const rest = entries.filter((entry) => entry.field !== field);
      const entry: FieldOption = {
        field,
        strategy: previous?.strategy ?? "MERGE",
      };
      if (value != null) entry.createMissing = value;
      return { ...options, fieldOptions: [...rest, entry] };
    });
  };

  const setSourceGenders = (
    endpoint: string,
    genders: string[] | null
  ): void => {
    patchSource(endpoint, (options) => ({
      ...options,
      performerGenders: genders,
    }));
  };

  const setSourceSwitch = (
    endpoint: string,
    key: "setCoverImage" | "setOrganized",
    value: boolean | null
  ): void => {
    patchSource(endpoint, (options) => ({ ...options, [key]: value }));
  };

  const save = (): void => {
    if (!state) return;
    setSaving(true);
    const edits = state.dirty
      .map((endpoint) => ({
        endpoint,
        options: state.sources[endpoint] ?? {},
      }))
      .filter(
        (edit) =>
          state.existing.includes(edit.endpoint) || setsAnything(edit.options)
      );
    writeIdentify(state.global, edits)
      .then(() => {
        toast(t("dp.identify.saved"));
        props.onClose();
      })
      .catch((error: unknown) =>
        toast(
          t("dp.identify.saveFailed", {
            message: String((error as Error)?.message ?? error),
          }),
          { variant: "danger" }
        )
      )
      .finally(() => setSaving(false));
  };

  const yes = nativeWord("true", "Yes");
  const no = nativeWord("false", "No");
  const strategyWord = (value: Strategy | null | undefined): string =>
    nativeWord(
      `actions.${String(value ?? "MERGE").toLowerCase()}`,
      STRATEGY_WORDS[(value ?? "MERGE") as Strategy]
    );
  const booleanWord = (value: boolean | null | undefined): string =>
    value ? yes : no;
  const inheritLabel = (inherited?: string): string =>
    inherited
      ? t("dp.identify.useDefaultWith", { value: inherited })
      : t("dp.identify.useDefault");

  const fieldLabel = (field: string): string => {
    const words = FIELD_WORDS[field] ?? { id: field, fallback: field };
    const lazy = LAZY_FIELD_WORDS[field];
    return nativeWord(words.id, lazy ? t(lazy) : words.fallback);
  };

  function renderGlobalRows(): unknown {
    const options = state?.global.fieldOptions ?? [];
    return options.map((entry) => {
      const appendOnly = entry.field === "stash_ids";
      return (
        <tr key={entry.field}>
          <td>{fieldLabel(entry.field)}</td>
          <td>
            {appendOnly ? (
              <span className="sdl-identify-append">
                {t("dp.identify.appendOnly")}
              </span>
            ) : (
              <Select
                value={entry.strategy ?? "MERGE"}
                options={STRATEGIES.map((value) => [
                  value,
                  strategyWord(value),
                ])}
                onChange={(value) =>
                  setStrategy(entry.field, value as Strategy)
                }
              />
            )}
          </td>
          <td>
            {CREATE_MISSING.has(entry.field) ? (
              <FormCheck
                id={`sdl-identify-create-${entry.field}`}
                type="checkbox"
                checked={entry.createMissing !== false}
                onChange={() =>
                  setCreateMissing(entry.field, entry.createMissing === false)
                }
              />
            ) : null}
          </td>
        </tr>
      );
    });
  }

  function renderSourceRows(endpoint: string): unknown {
    const raw = state?.sources[endpoint] ?? {};
    return FIELDS.map((field) => {
      const saved = (raw.fieldOptions ?? []).find(
        (entry) => entry.field === field
      );
      const strategy = saved?.strategy ?? "";
      const inherited = (state?.global.fieldOptions ?? []).find(
        (entry) => entry.field === field
      );
      const appendOnly = field === "stash_ids";
      const missing =
        saved?.createMissing == null ? "" : String(saved.createMissing);
      return (
        <tr key={field}>
          <td>{fieldLabel(field)}</td>
          <td>
            {appendOnly ? (
              <span className="sdl-identify-append">
                {t("dp.identify.appendOnly")}
              </span>
            ) : (
              <Select
                id={`sdl-identify-${endpoint}-${field}-strategy`}
                value={strategy}
                options={[
                  ["", inheritLabel(strategyWord(inherited?.strategy))],
                  ...STRATEGIES.map((value): [string, string] => [
                    value,
                    strategyWord(value),
                  ]),
                ]}
                onChange={(value) =>
                  setSourceStrategy(
                    endpoint,
                    field,
                    (value || null) as Strategy | null
                  )
                }
              />
            )}
          </td>
          <td>
            {CREATE_MISSING.has(field) && !appendOnly && strategy ? (
              <Select
                id={`sdl-identify-${endpoint}-${field}-create`}
                value={missing}
                options={[
                  [
                    "",
                    inheritLabel(
                      booleanWord(inherited?.createMissing !== false)
                    ),
                  ],
                  ["true", yes],
                  ["false", no],
                ]}
                onChange={(value) =>
                  setSourceCreateMissing(
                    endpoint,
                    field,
                    value === "" ? null : value === "true"
                  )
                }
              />
            ) : null}
          </td>
        </tr>
      );
    });
  }

  function renderSourceEditor(endpoint: string): unknown {
    const raw = state?.sources[endpoint] ?? {};
    const genders = raw.performerGenders ?? null;
    const inheritedGenders = state?.global.performerGenders ?? [];
    const cover = raw.setCoverImage ?? null;
    const organized = raw.setOrganized ?? null;
    const toggleOptions = (inherited: boolean): Array<[string, string]> => [
      ["", inheritLabel(booleanWord(inherited))],
      ["true", yes],
      ["false", no],
    ];
    return (
      <>
        <p className="sdl-identify-hint">{t("dp.identify.inheritHint")}</p>
        <h5>{t("dp.identify.sectionDefaults")}</h5>
        <div className="sdl-identify-genders">
          <div className="sdl-identify-label">{t("dp.identify.genders")}</div>
          <FormCheck
            id={`sdl-identify-${endpoint}-genders`}
            type="checkbox"
            checked={genders === null}
            onChange={() =>
              setSourceGenders(
                endpoint,
                genders === null ? [...inheritedGenders] : null
              )
            }
            label={inheritLabel()}
          />
          {genders === null
            ? null
            : GENDERS.map((gender) => (
                <FormCheck
                  key={gender}
                  id={`sdl-identify-${endpoint}-gender-${gender}`}
                  type="checkbox"
                  checked={(genders ?? []).includes(gender)}
                  onChange={() => {
                    const current = genders ?? [];
                    setSourceGenders(
                      endpoint,
                      current.includes(gender)
                        ? current.filter((entry) => entry !== gender)
                        : [...current, gender]
                    );
                  }}
                  label={nativeWord(
                    `gender_types.${gender}`,
                    GENDER_WORDS[gender] ?? gender
                  )}
                />
              ))}
        </div>
        <div className="sdl-identify-toggles">
          <div className="sdl-identify-toggle">
            <span className="sdl-identify-label">
              {t("dp.identify.setCover")}
            </span>
            <Select
              id={`sdl-identify-${endpoint}-cover`}
              value={cover === null ? "" : String(cover)}
              options={toggleOptions(state?.global.setCoverImage !== false)}
              onChange={(value) =>
                setSourceSwitch(
                  endpoint,
                  "setCoverImage",
                  value === "" ? null : value === "true"
                )
              }
            />
          </div>
          <div className="sdl-identify-toggle">
            <span className="sdl-identify-label">
              {t("dp.identify.setOrganized")}
            </span>
            <Select
              id={`sdl-identify-${endpoint}-organized`}
              value={organized === null ? "" : String(organized)}
              options={toggleOptions(state?.global.setOrganized === true)}
              onChange={(value) =>
                setSourceSwitch(
                  endpoint,
                  "setOrganized",
                  value === "" ? null : value === "true"
                )
              }
            />
          </div>
        </div>
        <h5>{t("dp.identify.sectionFields")}</h5>
        <Table responsive size="sm" className="sdl-identify-table">
          <thead>
            <tr>
              <th>{t("dp.identify.field")}</th>
              <th>{t("dp.identify.strategy")}</th>
              <th>{t("dp.identify.createMissing")}</th>
            </tr>
          </thead>
          <tbody>{renderSourceRows(endpoint)}</tbody>
        </Table>
      </>
    );
  }

  function renderGlobalEditor(): unknown {
    return (
      <>
        <h5>{t("dp.identify.sectionDefaults")}</h5>
        <div className="sdl-identify-genders">
          <div className="sdl-identify-label">{t("dp.identify.genders")}</div>
          {GENDERS.map((gender) => (
            <FormCheck
              key={gender}
              id={`sdl-identify-gender-${gender}`}
              type="checkbox"
              checked={(state?.global.performerGenders ?? []).includes(gender)}
              onChange={() => toggleGender(gender)}
              label={nativeWord(
                `gender_types.${gender}`,
                GENDER_WORDS[gender] ?? gender
              )}
            />
          ))}
          <div className="sdl-identify-hint">
            {t("dp.identify.gendersHint")}
          </div>
        </div>
        <div className="sdl-identify-toggles">
          <FormCheck
            id="sdl-identify-cover"
            type="checkbox"
            checked={state?.global.setCoverImage !== false}
            onChange={() =>
              patchGlobal({ setCoverImage: !state?.global.setCoverImage })
            }
            label={t("dp.identify.setCover")}
          />
          <FormCheck
            id="sdl-identify-organized"
            type="checkbox"
            checked={state?.global.setOrganized === true}
            onChange={() =>
              patchGlobal({ setOrganized: !state?.global.setOrganized })
            }
            label={t("dp.identify.setOrganized")}
          />
        </div>
        <h5>{t("dp.identify.sectionFields")}</h5>
        <Table responsive size="sm" className="sdl-identify-table">
          <thead>
            <tr>
              <th>{t("dp.identify.field")}</th>
              <th>{t("dp.identify.strategy")}</th>
              <th>{t("dp.identify.createMissing")}</th>
            </tr>
          </thead>
          <tbody>{renderGlobalRows()}</tbody>
        </Table>
      </>
    );
  }

  return (
    <Modal show onHide={props.onClose} size="lg" centered keyboard>
      <ModalHeader closeButton closeLabel={t("dp.identify.cancel")}>
        <ModalTitle>{t("dp.identify.title")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <p className="sdl-identify-note">{t("dp.identify.note")}</p>
        {failed ? (
          <div className="sdl-identify-error">
            {t("dp.identify.loadFailed")}
            <Button size="sm" variant="secondary" onClick={load}>
              {t("dp.state.retry")}
            </Button>
          </div>
        ) : !state ? (
          <Spinner animation="border" size="sm" role="status" />
        ) : (
          <>
            <div className="sdl-identify-sources">
              <span className="sdl-identify-label">
                {t("dp.identify.sources")}
              </span>
              <Button
                size="sm"
                variant={mode === "" ? "primary" : "secondary"}
                onClick={() => setMode("")}
              >
                {t("dp.identify.sourceDefault")}
              </Button>
              {(state.boxes ?? []).map((box) => (
                <Button
                  key={box.endpoint}
                  size="sm"
                  variant={mode === box.endpoint ? "primary" : "secondary"}
                  onClick={() => setMode(box.endpoint)}
                >
                  {box.name || box.endpoint}
                </Button>
              ))}
            </div>
            {mode === "" ? renderGlobalEditor() : renderSourceEditor(mode)}
          </>
        )}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onClick={props.onClose}>
          {t("dp.identify.cancel")}
        </Button>
        <Button variant="primary" disabled={!state || saving} onClick={save}>
          {saving ? (
            <Spinner animation="border" size="sm" role="status" />
          ) : (
            t("dp.identify.save")
          )}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

/** The settings row's control: a button that opens the editor. */
export function ImportIdentifySetting(): unknown {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {t("dp.settings.importOptionsEdit")}
      </Button>
      {open ? <IdentifyOptionsDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}
