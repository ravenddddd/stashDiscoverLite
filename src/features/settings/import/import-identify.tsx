// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The import's view of Stash's Identify options — read-only.
 *
 * The native Taggers/Identify dialog cannot be rendered from a plugin (it is
 * not on `PluginApi`), so this mirrors the half of it that applies to an
 * import: performer genders, the cover and organized switches, and the
 * per-field strategy table. It only reads `configuration.defaults.identify`.
 *
 * It is deliberately not an editor: those settings belong to Stash, and a
 * second writer here would drift from the Taggers the moment either side
 * changed. The dialog's note says where the real controls are.
 *
 * Stash keeps two layers there: the defaults, and one sparse override list
 * per stash-box source. A source's unset (null) option means "inherit the
 * default", so the source tabs render that as "Use default (…)" rather than
 * resolving the value away.
 *
 * The import searches for no match, so the dialog's match-related options
 * (skip rules, query method) have no meaning here and are not shown.
 */
import { callGQL } from "@/api/stash";
import { getSourceRows } from "@/data/source-rows";
import { t, tn } from "@/lib/i18n";
import {
  Button,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  Spinner,
  Table,
} from "@/native/stash";
import { React } from "@/ui/react";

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

/** What the dialog shows, with Stash's dialog defaults filled in. */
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

interface ViewState {
  global: IdentifyOptions;
  boxes: BoxTab[];
  /** Saved per-source options, keyed by endpoint; sparse. */
  sources: Record<string, RawOptions>;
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
const STRATEGIES: readonly Strategy[] = ["MERGE", "OVERWRITE", "IGNORE"];
const STRATEGY_WORDS: Record<Strategy, string> = {
  MERGE: "Merge",
  OVERWRITE: "Overwrite",
  IGNORE: "Skip",
};

/** Stash treats a missing or invalid strategy as MERGE. */
function strategyOf(value: unknown): Strategy {
  const text = String(value ?? "").toUpperCase();
  return STRATEGIES.includes(text as Strategy) ? (text as Strategy) : "MERGE";
}

// The same set of option fields is read for the defaults and for every
// source; the ones the dialog does not show are simply ignored.
const OPTION_FIELDS =
  "fieldOptions{field strategy createMissing} performerGenders " +
  "setCoverImage setOrganized includeMalePerformers skipMultipleMatches " +
  "skipMultipleMatchTag skipSingleNamePerformers skipSingleNamePerformerTag";
const READ_QUERY =
  "query{configuration{defaults{identify{" +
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
      // Stash's server defaults: MERGE, and no creation for the three fields
      // that can create. The dialog's own run defaults are not saved.
      strategy: strategyOf(entry?.strategy),
      createMissing: CREATE_MISSING.has(field)
        ? entry?.createMissing === true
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
  boxes: BoxTab[];
}

/**
 * Reads the saved Identify defaults, plus the sources this dialog covers.
 *
 * The source list comes from the backend (names, the reader's switches, and
 * the capability verdict). A source that is switched off or that is not a
 * stash-box is left out: an import cannot use it, so its overrides have
 * nothing to act on.
 */
async function readConfig(): Promise<Loaded> {
  const [data, rows] = await Promise.all([
    callGQL<{
      configuration?: {
        defaults?: { identify?: IdentifyConfig | null };
      };
    }>(READ_QUERY),
    getSourceRows({ probe: true }).catch(() => []),
  ]);
  const configuration = data?.configuration ?? {};
  return {
    config: configuration.defaults?.identify ?? {},
    boxes: rows
      .filter((row) => row.enabled && row.status === "ok")
      .map((row) => ({
        endpoint: endpointKey(row.endpoint),
        name: String(row.name || row.endpoint || "").trim(),
      }))
      .filter((box) => box.endpoint),
  };
}

function entryEndpoint(entry: unknown): string {
  const saved = (entry ?? {}) as SavedSource;
  return endpointKey(saved.source?.stash_box_endpoint);
}

/** The options editor, as a modal. */
export function IdentifyOptionsDialog(props: { onClose(): void }): unknown {
  const [state, setState] = React.useState<ViewState | null>(null);
  const [mode, setMode] = React.useState("");
  const [failed, setFailed] = React.useState(false);

  const load = React.useCallback((): void => {
    setFailed(false);
    setState(null);
    setMode("");
    readConfig()
      .then((loaded) => {
        const sources: Record<string, RawOptions> = {};
        for (const entry of loaded.config.sources ?? []) {
          const endpoint = entryEndpoint(entry);
          if (endpoint) sources[endpoint] = entry?.options ?? {};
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
        });
      })
      .catch(() => setFailed(true));
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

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
      ? t("sdl.settings.scan.metadata.identify.useDefaultWith", {
          base: tn("actions.use_default"),
          value: inherited,
        })
      : tn("actions.use_default");
  const fieldLabel = (field: string): string => {
    const words = FIELD_WORDS[field] ?? { id: field, fallback: field };
    return nativeWord(words.id, words.fallback);
  };
  const genderLabel = (gender: string): string =>
    nativeWord(`gender_types.${gender}`, GENDER_WORDS[gender] ?? gender);
  const genderList = (genders: readonly string[]): string =>
    genders.map((gender) => genderLabel(gender)).join(" · ");

  function renderGlobalRows(): unknown {
    const options = state?.global.fieldOptions ?? [];
    return options.map((entry) => {
      const appendOnly = entry.field === "stash_ids";
      return (
        <tr key={entry.field}>
          <td>{fieldLabel(entry.field)}</td>
          <td className="sdl-identify-value">
            {appendOnly ? (
              <span className="sdl-identify-append">
                {t("sdl.settings.scan.metadata.identify.appendOnly")}
              </span>
            ) : (
              strategyWord(entry.strategy)
            )}
          </td>
          <td className="sdl-identify-value">
            {CREATE_MISSING.has(entry.field)
              ? booleanWord(entry.createMissing === true)
              : ""}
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
      const inherited = (state?.global.fieldOptions ?? []).find(
        (entry) => entry.field === field
      );
      const appendOnly = field === "stash_ids";
      return (
        <tr key={field}>
          <td>{fieldLabel(field)}</td>
          <td className="sdl-identify-value">
            {appendOnly ? (
              <span className="sdl-identify-append">
                {t("sdl.settings.scan.metadata.identify.appendOnly")}
              </span>
            ) : saved ? (
              // Stash is field-level first-wins: an entry here shadows the
              // default layer even when its own value is empty. It does not
              // inherit, so say what the import will actually do.
              saved.strategy ? (
                strategyWord(strategyOf(saved.strategy))
              ) : (
                <span className="sdl-identify-unset">
                  {t("sdl.settings.scan.metadata.identify.unsetWith", {
                    value: strategyWord("MERGE"),
                  })}
                </span>
              )
            ) : (
              <span className="sdl-identify-inherit">
                {inheritLabel(strategyWord(inherited?.strategy))}
              </span>
            )}
          </td>
          <td className="sdl-identify-value">
            {CREATE_MISSING.has(field) && !appendOnly ? (
              saved ? (
                saved.createMissing == null ? (
                  <span className="sdl-identify-unset">
                    {t("sdl.settings.scan.metadata.identify.unsetWith", {
                      value: booleanWord(false),
                    })}
                  </span>
                ) : (
                  booleanWord(saved.createMissing)
                )
              ) : (
                <span className="sdl-identify-inherit">
                  {inheritLabel(booleanWord(inherited?.createMissing === true))}
                </span>
              )
            ) : (
              ""
            )}
          </td>
        </tr>
      );
    });
  }

  /** The three default options, as rows; `source` null is the defaults tab. */
  function renderOptionRows(source: string | null): unknown {
    const raw = source === null ? null : (state?.sources[source] ?? {});
    const global = state?.global;
    const cell = (value: unknown): unknown => (
      <td className="sdl-identify-value">{value}</td>
    );
    /** An inherited value reads muted, the same as in the field table. */
    const inherited = (value: string): unknown => (
      <span className="sdl-identify-inherit">{value}</span>
    );
    const genders = raw ? (raw.performerGenders ?? null) : null;
    const cover = raw ? (raw.setCoverImage ?? null) : null;
    const organized = raw ? (raw.setOrganized ?? null) : null;
    return (
      <>
        <tr>
          <td>{tn("config.tasks.identify.performer_genders")}</td>
          {raw
            ? cell(
                genders === null
                  ? inherited(inheritLabel())
                  : genderList(genders)
              )
            : cell(genderList(global?.performerGenders ?? []))}
        </tr>
        <tr>
          <td>{tn("config.tasks.identify.set_cover_images")}</td>
          {raw
            ? cell(
                cover === null
                  ? inherited(inheritLabel(booleanWord(global?.setCoverImage)))
                  : booleanWord(cover)
              )
            : cell(booleanWord(global?.setCoverImage))}
        </tr>
        <tr>
          <td>{tn("config.tasks.identify.set_organized")}</td>
          {raw
            ? cell(
                organized === null
                  ? inherited(inheritLabel(booleanWord(global?.setOrganized)))
                  : booleanWord(organized)
              )
            : cell(booleanWord(global?.setOrganized))}
        </tr>
      </>
    );
  }

  function renderSourceEditor(endpoint: string): unknown {
    const box = state?.boxes.find((entry) => entry.endpoint === endpoint);
    const sourceName = box?.name || endpoint;
    return (
      <>
        <h5>
          {tn("config.tasks.identify.source_options", {
            source: sourceName,
          })}
        </h5>
        <Table
          responsive
          size="sm"
          className="sdl-identify-table sdl-identify-options-table"
        >
          <thead>
            <tr>
              <th>{t("sdl.settings.scan.options.option")}</th>
              <th>{t("sdl.settings.scan.options.value")}</th>
            </tr>
          </thead>
          <tbody>{renderOptionRows(endpoint)}</tbody>
        </Table>
        <h5>{tn("config.tasks.identify.field_options")}</h5>
        <Table responsive size="sm" className="sdl-identify-table">
          <thead>
            <tr>
              <th>{tn("config.tasks.identify.field")}</th>
              <th>{tn("config.tasks.identify.strategy")}</th>
              <th>{tn("config.tasks.identify.create_missing")}</th>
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
        <h5>{tn("config.tasks.identify.default_options")}</h5>
        <Table
          responsive
          size="sm"
          className="sdl-identify-table sdl-identify-options-table"
        >
          <thead>
            <tr>
              <th>{t("sdl.settings.scan.options.option")}</th>
              <th>{t("sdl.settings.scan.options.value")}</th>
            </tr>
          </thead>
          <tbody>{renderOptionRows(null)}</tbody>
        </Table>
        <h5>{tn("config.tasks.identify.field_options")}</h5>
        <Table responsive size="sm" className="sdl-identify-table">
          <thead>
            <tr>
              <th>{tn("config.tasks.identify.field")}</th>
              <th>{tn("config.tasks.identify.strategy")}</th>
              <th>{tn("config.tasks.identify.create_missing")}</th>
            </tr>
          </thead>
          <tbody>{renderGlobalRows()}</tbody>
        </Table>
      </>
    );
  }

  return (
    <Modal show onHide={props.onClose} size="lg" centered keyboard>
      <ModalHeader closeButton closeLabel={tn("actions.close")}>
        <ModalTitle>{t("sdl.settings.scan.metadata.title")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        {failed ? (
          <div className="sdl-identify-error">
            {t("sdl.settings.scan.options.loadFailed", {
              task: tn("actions.identify"),
            })}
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
                {tn("config.tasks.identify.sources")}
              </span>
              {[
                {
                  key: "",
                  label: t("sdl.settings.scan.metadata.identify.sourceDefault"),
                },
                ...(state.boxes ?? []).map((box) => ({
                  key: box.endpoint,
                  label: box.name || box.endpoint,
                })),
              ].map((row) => (
                <Button
                  key={row.key || "default"}
                  size="sm"
                  variant={mode === row.key ? "primary" : "secondary"}
                  onClick={() => setMode(row.key)}
                >
                  {row.label}
                </Button>
              ))}
            </div>
            {mode === "" ? renderGlobalEditor() : renderSourceEditor(mode)}
          </>
        )}
      </ModalBody>
      <ModalFooter className="sdl-identify-footer">
        <span>
          {t("sdl.settings.scan.options.note", {
            task: tn("actions.identify"),
            settings: tn("settings"),
            tasks: tn("config.categories.tasks"),
          })}
        </span>
      </ModalFooter>
    </Modal>
  );
}

/** The settings row's control: a button that opens the viewer. */
export function ImportIdentifySetting(): unknown {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {t("sdl.settings.general.view")}
      </Button>
      {open ? <IdentifyOptionsDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}
