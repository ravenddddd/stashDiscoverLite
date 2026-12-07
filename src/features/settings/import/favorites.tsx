/**
 * "Import favourites": subscribe, in one move, the performers, studios and
 * tags the reader has already marked as favourites in Stash.
 *
 * Favourites are Stash's own flag (the heart); following is this plugin's
 * custom field. The dialog is the bridge: it counts each kind's favourites,
 * shows how many are ignored (those are never opened up by a bulk action —
 * "ignored" is an explicit no) or already subscribed, and writes the rest.
 *
 * The write is one `bulkPerformerUpdate` for performers. The bulk studio and
 * tag inputs carry no `custom_fields`, so those go one update per entity, a
 * few at a time: favourites are hand-picked, not thousands.
 */
import { callGQL } from "@/api/stash";
import { pluginErrorMessage } from "@/api/plugin-op";
import { t, tn } from "@/lib/i18n";
import {
  Button,
  faRss,
  faTags,
  faUser,
  faVideo,
  FormSwitch,
  Icon,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  Spinner,
} from "@/native/stash";
import { React } from "@/ui/react";
import { stateOf, STATE_FIELD } from "@/data/state-field";
import {
  type EntityKind,
  type EntityState,
  writeState,
} from "@/features/entity/state/api";
import { refreshEntityStates } from "@/features/entity/state/store";

/** One favourite, as Stash answers for the list. */
export interface FavoriteRow {
  id: string;
  state: EntityState | null;
}

/** What the dialog will do with a kind's favourites. */
export interface FavoritePlan {
  /** Ids to write `subscribed` onto. */
  subscribe: string[];
  /** Favourite but ignored: left exactly as they are. */
  ignored: number;
  /** Favourite and already followed: nothing to write. */
  subscribed: number;
}

const KINDS: EntityKind[] = ["performer", "studio", "tag"];

const ICONS: Record<EntityKind, unknown> = {
  performer: faUser,
  studio: faVideo,
  tag: faTags,
};

const QUERIES: Record<
  EntityKind,
  {
    query: string;
    variables: Record<string, unknown>;
    field: string;
    collection: string;
  }
> = {
  performer: {
    query:
      "query($f:PerformerFilterType!){findPerformers(performer_filter:$f," +
      "filter:{per_page:-1}){performers{id custom_fields}}}",
    // The performer filter spells it differently from the other two.
    variables: { f: { filter_favorites: true } },
    field: "findPerformers",
    collection: "performers",
  },
  studio: {
    query:
      "query($f:StudioFilterType!){findStudios(studio_filter:$f," +
      "filter:{per_page:-1}){studios{id custom_fields}}}",
    variables: { f: { favorite: true } },
    field: "findStudios",
    collection: "studios",
  },
  tag: {
    query:
      "query($f:TagFilterType!){findTags(tag_filter:$f," +
      "filter:{per_page:-1}){tags{id custom_fields}}}",
    variables: { f: { favorite: true } },
    field: "findTags",
    collection: "tags",
  },
};

/** The favourites of one kind, with whatever state they already carry. */
export async function fetchFavorites(kind: EntityKind): Promise<FavoriteRow[]> {
  const spec = QUERIES[kind];
  const data = await callGQL<
    Record<
      string,
      | Record<string, Array<{ id?: string; custom_fields?: unknown }>>
      | undefined
    >
  >(spec.query, spec.variables);
  const rows = data?.[spec.field]?.[spec.collection] ?? [];
  const out: FavoriteRow[] = [];
  for (const row of rows) {
    const id = String(row?.id ?? "");
    if (!id) continue;
    const fields = row?.custom_fields as Record<string, unknown> | undefined;
    out.push({ id, state: stateOf(fields?.[STATE_FIELD]) });
  }
  return out;
}

/**
 * Splits a kind's favourites into what to write and what to leave.
 *
 * Ignored is not a value this dialog may overwrite: the reader said no, and a
 * bulk "import" is not the place to take it back. Already-subscribed rows are
 * not written again — the count then means what the button says it means.
 */
export function planFavorites(rows: readonly FavoriteRow[]): FavoritePlan {
  const subscribe: string[] = [];
  let ignored = 0;
  let subscribed = 0;
  for (const row of rows) {
    if (row.state === "ignored") ignored++;
    else if (row.state === "subscribed") subscribed++;
    else subscribe.push(row.id);
  }
  return { subscribe, ignored, subscribed };
}

/** Runs `task` over `items`, `limit` at a time. */
async function mapLimit<T>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<void>
): Promise<void> {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, () =>
    (async () => {
      while (cursor < items.length) {
        const item = items[cursor];
        cursor++;
        await task(item as T);
      }
    })()
  );
  await Promise.all(workers);
}

/** Writes `subscribed` onto the ids, one request per kind's shape. */
export async function subscribeFavorites(
  kind: EntityKind,
  ids: readonly string[]
): Promise<void> {
  if (!ids.length) return;
  if (kind === "performer") {
    await callGQL(
      "mutation($input:BulkPerformerUpdateInput!){bulkPerformerUpdate(input:$input){id}}",
      {
        input: {
          ids: [...ids],
          custom_fields: { partial: { [STATE_FIELD]: "subscribed" } },
        },
      }
    );
    return;
  }
  // The studio and tag bulk inputs have no custom_fields on the Stash this
  // plugin runs against; the per-entity update is the one that carries them.
  await mapLimit(ids, 4, (id) => writeState(kind, id, "subscribed"));
}

export interface ImportFavoritesResult {
  subscribed: number;
  skipped: number;
  /** How many of each kind were subscribed, for the result toast. */
  byKind: Record<EntityKind, number>;
}

/** The names Stash gives each kind, singular and plural. */
const KIND_NAMES: Record<EntityKind, { one: string; many: string }> = {
  performer: { one: "performer", many: "performers" },
  studio: { one: "studio", many: "studios" },
  tag: { one: "tag", many: "tags" },
};

/** The completed import, one clause per kind that actually got a row. */
export function favoriteDoneText(result: ImportFavoritesResult): string {
  const parts = KINDS.filter((kind) => result.byKind[kind] > 0).map((kind) => {
    const n = result.byKind[kind];
    return t("sdl.settings.plugin.favorites.done.item", {
      name: tn(n === 1 ? KIND_NAMES[kind].one : KIND_NAMES[kind].many),
      n,
    });
  });
  return t("sdl.settings.plugin.favorites.done", {
    parts: parts.join(t("sdl.general.joiner")),
  });
}

/** One count line: what the kind holds, and what the action makes of it. */
export function favoriteSummary(plan: FavoritePlan): string {
  const total = plan.subscribe.length + plan.ignored + plan.subscribed;
  if (!total) return t("sdl.settings.plugin.favorites.summary.none");
  if (plan.ignored && plan.subscribed)
    return t("sdl.settings.plugin.favorites.summary.both", {
      n: total,
      ignored: plan.ignored,
      already: plan.subscribed,
    });
  if (plan.ignored)
    return t("sdl.settings.plugin.favorites.summary.ignored", {
      n: total,
      ignored: plan.ignored,
    });
  if (plan.subscribed)
    return t("sdl.settings.plugin.favorites.summary.already", {
      n: total,
      already: plan.subscribed,
    });
  return t("sdl.settings.plugin.favorites.summary", { n: total });
}

function KindRow(props: {
  kind: EntityKind;
  plan: FavoritePlan;
  checked: boolean;
  disabled: boolean;
  onToggle(): void;
}): unknown {
  return (
    <div className="setting" data-kind={props.kind}>
      <div>
        <h3>
          <Icon icon={ICONS[props.kind]} /> {tn(props.kind)}
        </h3>
        <div className="sub-heading">{favoriteSummary(props.plan)}</div>
      </div>
      <div>
        <FormSwitch
          id={`sdl-favorites-${props.kind}`}
          checked={props.checked}
          disabled={props.disabled}
          onChange={props.onToggle}
        />
      </div>
    </div>
  );
}

/**
 * The dialog. Mounted only while open (the settings row owns that), so the
 * counts are read once each time the reader asks to import.
 */
export function ImportFavoritesDialog(props: {
  onClose(): void;
  onDone(result: ImportFavoritesResult): void;
}): unknown {
  const [rows, setRows] = React.useState<Record<
    EntityKind,
    FavoriteRow[]
  > | null>(null);
  const [loadError, setLoadError] = React.useState("");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [chosen, setChosen] = React.useState<Record<EntityKind, boolean>>({
    performer: true,
    studio: true,
    tag: true,
  });

  React.useEffect(() => {
    let live = true;
    Promise.all(KINDS.map((kind) => fetchFavorites(kind)))
      .then(([performers, studios, tags]) => {
        if (!live) return;
        setRows({
          performer: performers as FavoriteRow[],
          studio: studios as FavoriteRow[],
          tag: tags as FavoriteRow[],
        });
      })
      .catch((cause: unknown) => {
        if (live) setLoadError(pluginErrorMessage(cause));
      });
    return () => {
      live = false;
    };
  }, []);

  const plans: Record<EntityKind, FavoritePlan> | null = rows
    ? {
        performer: planFavorites(rows.performer),
        studio: planFavorites(rows.studio),
        tag: planFavorites(rows.tag),
      }
    : null;

  const total = plans
    ? KINDS.reduce(
        (sum, kind) =>
          sum +
          (chosen[kind] ? (plans[kind] as FavoritePlan).subscribe.length : 0),
        0
      )
    : 0;

  const run = (): void => {
    if (!plans || busy || !total) return;
    setBusy(true);
    setError("");
    let subscribed = 0;
    let skipped = 0;
    const byKind: Record<EntityKind, number> = {
      performer: 0,
      studio: 0,
      tag: 0,
    };
    const jobs: Array<Promise<void>> = [];
    for (const kind of KINDS) {
      if (!chosen[kind]) continue;
      const plan = plans[kind];
      skipped += plan.ignored;
      if (!plan.subscribe.length) continue;
      jobs.push(
        subscribeFavorites(kind, plan.subscribe).then(() => {
          subscribed += plan.subscribe.length;
          byKind[kind] = plan.subscribe.length;
        })
      );
    }
    Promise.all(jobs)
      .then(() => {
        void refreshEntityStates();
        props.onDone({ subscribed, skipped, byKind });
        props.onClose();
      })
      .catch((cause: unknown) => {
        setError(pluginErrorMessage(cause));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <Modal show onHide={props.onClose} keyboard className="sdl-favorites-modal">
      <ModalHeader closeButton closeLabel={t("sdl.general.close")}>
        <ModalTitle>
          <Icon icon={faRss} /> {t("sdl.settings.plugin.favorites")}
        </ModalTitle>
      </ModalHeader>
      <ModalBody>
        <p>{t("sdl.settings.plugin.favorites.intro")}</p>
        {loadError ? (
          <p className="text-danger">
            {t("sdl.general.failed", {
              subject: t("sdl.settings.plugin.favorites.subject"),
              message: loadError,
            })}
          </p>
        ) : plans ? (
          <div className="setting-section">
            <h1 />
            <div className="card">
              {KINDS.map((kind) => {
                const plan = plans[kind] as FavoritePlan;
                return (
                  <KindRow
                    key={kind}
                    kind={kind}
                    plan={plan}
                    checked={chosen[kind] ?? false}
                    disabled={busy || !plan.subscribe.length}
                    onToggle={() =>
                      setChosen((current) => ({
                        ...current,
                        [kind]: !current[kind],
                      }))
                    }
                  />
                );
              })}
            </div>
          </div>
        ) : (
          <div className="sdl-dp-state">
            <Spinner animation="border" role="status" />
            <span className="sr-only">{t("dp.state.loading")}</span>
          </div>
        )}
        {error ? <p className="text-danger">{error}</p> : null}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" disabled={busy} onClick={props.onClose}>
          {tn("actions.cancel")}
        </Button>
        <Button variant="primary" disabled={busy || total === 0} onClick={run}>
          {busy ? (
            <Spinner animation="border" size="sm" role="status" />
          ) : (
            t("sdl.settings.plugin.favorites.confirm", { n: total })
          )}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

/**
 * The settings row: the heading and hint on the left, the button that opens
 * the dialog on the right, and the dialog itself while it is open. `onDone` is
 * the page's business — the dialog reports what it wrote, the settings page
 * says so and refreshes.
 */
export function ImportFavoritesSection(props: {
  onDone(result: ImportFavoritesResult): void;
}): unknown {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="setting sdl-setting-block">
      <div>
        <h3>{t("sdl.settings.plugin.favorites")}</h3>
        <div className="sub-heading">
          {t("sdl.settings.plugin.favorites.hint")}
        </div>
      </div>
      <div>
        <Button
          variant="secondary"
          className="sdl-favorites-open"
          onClick={() => setOpen(true)}
        >
          <Icon icon={faRss} /> {tn("actions.import")}
        </Button>
      </div>
      {open ? (
        <ImportFavoritesDialog
          onClose={() => setOpen(false)}
          onDone={props.onDone}
        />
      ) : null}
    </div>
  );
}
