/**
 * The state field in Stash's bulk edit dialog.
 *
 * Stash's bulk dialogs cannot be given a field from outside — the dialog is a
 * plain component with its own private state, and the mutation it sends is
 * built from that state — so this is done in two halves that never touch the
 * dialog's logic:
 *
 * 1. A row of our own, drawn into the dialog's form. The three dialogs carry
 *    distinct class names (`edit-performers-dialog`, `edit-studios-dialog`,
 *    `edit-tags-dialog`), which is what says which mutation the open dialog
 *    will send; the row is ours, its value lives here, and its "leave
 *    unchanged" default means an untouched dialog goes out exactly as Stash
 *    built it.
 * 2. An Apollo link in front of Stash's own, which merges `custom_fields` into
 *    that mutation as it leaves the page. `CustomFieldsInput` is what makes
 *    this safe: `partial` sets the one key and leaves every other field of
 *    every selected entity alone, and `remove` deletes only that key.
 *
 * Applying the row as it is picked would break the dialog's Cancel; merging on
 * the way out is what makes the state behave like every other field in it.
 */
import { t } from "@/lib/i18n";
import {
  apolloLibraries,
  faBan,
  faEyeSlash,
  faRss,
  FormControl,
  Icon,
  reactSelect,
  stashClient,
} from "@/native/stash";
import { getReactDOMClient, hasReact, React } from "@/ui/react";
import { STATE_FIELD } from "@/data/state-field";
import type { EntityKind } from "./entity-state-api";
import { refreshEntityStates } from "./entity-state-store";

/** What the row is about to write: nothing, one state, or the key's removal. */
type BulkChoice = "" | "subscribed" | "ignored" | "remove";

interface DialogSpec {
  kind: EntityKind;
  /** The dialog's own class: it is how the open dialog is recognised. */
  dialog: string;
  /** The mutation it sends; the fields ride along on this one only. */
  mutation: string;
}

const DIALOGS: DialogSpec[] = [
  {
    kind: "performer",
    dialog: "edit-performers-dialog",
    mutation: "bulkPerformerUpdate",
  },
  {
    kind: "studio",
    dialog: "edit-studios-dialog",
    mutation: "bulkStudioUpdate",
  },
  {
    kind: "tag",
    dialog: "edit-tags-dialog",
    mutation: "bulkTagUpdate",
  },
];

const SLOT_CLASS = "sdl-bulk-state-slot";
const ROW_ID = "sdl-bulk-state";

/** What the open dialog's row is about to write (one dialog is open at a time). */
let pending: BulkChoice = "";
let pendingKind: EntityKind | null = null;

interface Mounted {
  node: HTMLElement;
  root: { render(node: unknown): void; unmount(): void };
}

const mounted = new Map<EntityKind, Mounted>();

// ──────────────────────────────── The row ────────────────────────────────

/** The dropdown's one removal-like option: it deletes the key, not a value. */
const REMOVE = "remove";

/** The glyph a choice wears, the same one the buttons and the cards use. */
function iconFor(value: string): unknown {
  if (value === REMOVE) return faBan;
  return value === "subscribed" ? faRss : faEyeSlash;
}

/** One line of the menu: the glyph, then the word every surface uses. */
function formatOptionLabel(option: { label: string; value: string }): unknown {
  return React.createElement(
    "span",
    { className: "sdl-option" },
    React.createElement(Icon, { icon: iconFor(option.value) }),
    option.label
  );
}

/**
 * The state dropdown, drawn with Stash's own react-select.
 *
 * The bulk dialog's other fields are react-select boxes, and a plain `<select>`
 * among them reads as bolted on — a different height, no clear indicator, no
 * glyph in the value. Clearing the box means "leave the state alone", the same
 * as clearing Stash's own studio field; "clear" is a value of its own because
 * removing the key is not the same as not asking.
 *
 * A host without react-select gets the plain control instead: the feature is
 * worth more than the styling.
 */
function StateSelect(props: {
  choice: BulkChoice;
  onChange(next: BulkChoice): void;
}): unknown {
  const options = [
    { value: "subscribed", label: t("sub.state.subscribe") },
    { value: "ignored", label: t("sub.state.ignore") },
    { value: REMOVE, label: t("sdl.filter.state.clear") },
  ];
  const picked = props.choice
    ? (options.find((one) => one.value === props.choice) ?? null)
    : null;

  const Select = reactSelect();
  if (Select) {
    return React.createElement(Select, {
      classNamePrefix: "react-select",
      inputId: ROW_ID,
      isClearable: true,
      isSearchable: false,
      // The dialog scrolls; the menu has to escape it.
      menuPortalTarget: document.body,
      placeholder: t("sdl.filter.state.keep"),
      value: picked,
      options,
      formatOptionLabel,
      components: { IndicatorSeparator: (): unknown => null },
      onChange: (option: { value?: string } | null) => {
        props.onChange((option?.value ?? "") as BulkChoice);
      },
    });
  }

  return (
    <FormControl
      className="input-control"
      id={ROW_ID}
      as="select"
      value={props.choice}
      onChange={(event: Event) => {
        props.onChange((event.target as HTMLSelectElement).value as BulkChoice);
      }}
    >
      <option value="">{t("sdl.filter.state.keep")}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </FormControl>
  );
}

function StateBulkRow(): unknown {
  const [choice, setChoice] = React.useState<BulkChoice>("");
  return (
    <div className="form-group row sdl-bulk-state" data-field="state">
      {/* Stash's own rows are `label.col-form-label.col-3` plus a `col-9`
          control — react-bootstrap's `Form.Label column xs={3}` — and the
          column width is what lines every dialog's fields up. Without it the
          label shrinks to its text and the control slides left. */}
      <label className="col-form-label col-3" htmlFor={ROW_ID}>
        {t("sdl.filter.state")}
      </label>
      <div className="col-9">
        <StateSelect
          choice={choice}
          onChange={(next) => {
            setChoice(next);
            pending = next;
          }}
        />
      </div>
    </div>
  );
}

// ─────────────────────────── The dialog's presence ───────────────────────

function mountRow(spec: DialogSpec, dialog: Element): void {
  const form = dialog.querySelector("form");
  if (!form) return;

  const node = document.createElement("div");
  node.className = SLOT_CLASS;
  form.insertBefore(node, form.firstChild);

  const client = getReactDOMClient();
  if (!client || !hasReact()) {
    node.remove();
    return;
  }

  const root = client.createRoot(node);
  root.render(React.createElement(StateBulkRow, null));
  mounted.set(spec.kind, { node, root });
  pendingKind = spec.kind;
  pending = "";
}

function dropRow(kind: EntityKind): void {
  const entry = mounted.get(kind);
  if (!entry) return;
  entry.root.unmount();
  entry.node.remove();
  mounted.delete(kind);
  if (pendingKind === kind) {
    pendingKind = null;
    pending = "";
  }
}

/**
 * Puts the row into whichever bulk dialog is open, and takes it out when that
 * dialog closes.
 *
 * Run from a MutationObserver rather than from a patch: the dialogs are not
 * patchable components, and their class names are the stable thing about them.
 * `scan` is idempotent — a pass that finds the row where it belongs writes
 * nothing — so it settles rather than looping.
 */
function scan(): void {
  for (const spec of DIALOGS) {
    const dialog = document.querySelector(`.${spec.dialog}`);
    const open = mounted.has(spec.kind);

    if (dialog && !open) {
      installBulkLink();
      mountRow(spec, dialog);
    } else if (!dialog && open) {
      dropRow(spec.kind);
    }
  }
}

// ─────────────────────────────── The link ────────────────────────────────

let linkInstalled = false;

/** The root field name of an operation, from the document's first definition. */
export function bulkOperationName(query: unknown): string {
  const definitions = (query as { definitions?: unknown[] } | undefined)
    ?.definitions;
  const first = definitions?.[0] as
    | {
        kind?: string;
        selectionSet?: { selections?: Array<{ name?: { value?: string } }> };
      }
    | undefined;
  if (first?.kind !== "OperationDefinition") return "";
  return String(first.selectionSet?.selections?.[0]?.name?.value ?? "");
}

interface OperationLike {
  query?: unknown;
  variables?: Record<string, unknown> | null;
}

/**
 * Adds one dialog's pending state to its bulk update, in place.
 *
 * Matched on the root field name from the schema rather than the operation name
 * codegen gives it, and never on the shape of the variables: the three bulk
 * updates all take an `ids` array, and writing a state onto scenes — which have
 * no such field — is not this plugin's business.
 *
 * @returns true when the operation was modified
 */
export function mergeStateIntoBulk(
  choice: Exclude<BulkChoice, "">,
  kind: EntityKind,
  operation: OperationLike
): boolean {
  const spec = DIALOGS.find((one) => one.kind === kind);
  if (!spec || bulkOperationName(operation.query) !== spec.mutation) {
    return false;
  }

  const input = operation.variables?.input as
    | Record<string, unknown>
    | undefined;
  if (!input) return false;

  const custom_fields =
    choice === "remove"
      ? { remove: [STATE_FIELD] }
      : { partial: { [STATE_FIELD]: choice } };
  operation.variables = {
    ...(operation.variables ?? {}),
    input: { ...input, custom_fields },
  };
  return true;
}

/** Adds the pending state to the operation that is about to be sent. */
function applyPending(operation: OperationLike): boolean {
  if (!pending || !pendingKind) return false;
  return mergeStateIntoBulk(pending, pendingKind, operation);
}

/** The observable Apollo hands back, as far as this plugin needs it. */
interface ObservableLike {
  map(next: (value: unknown) => unknown): ObservableLike;
}

interface ApolloLinkClass {
  new (
    request: (
      operation: {
        query?: unknown;
        variables?: Record<string, unknown> | null;
      },
      forward: (operation: unknown) => unknown
    ) => unknown
  ): unknown;
  from(links: unknown[]): unknown;
}

/**
 * Wheels in front of Stash's Apollo chain, the first time a bulk dialog opens.
 *
 * Installed lazily so a reader who never edits in bulk never has the client
 * touched. `setLink` replaces the whole chain, so the existing link is passed
 * through explicitly.
 */
function installBulkLink(): void {
  if (linkInstalled) return;

  const Apollo = apolloLibraries();
  const Link = Apollo?.ApolloLink as ApolloLinkClass | undefined;
  const client = stashClient();
  if (!Link || !client?.link || typeof client.setLink !== "function") {
    return;
  }

  const previous = client.link;
  const interceptor = new Link(
    (operation: OperationLike, forward: (one: unknown) => unknown) => {
      if (!applyPending(operation)) return forward(operation);

      const sent = forward(operation);
      const observable = sent as ObservableLike | undefined;
      if (!observable || typeof observable.map !== "function") return sent;

      // Only once the server has accepted it: a failed Apply leaves the row
      // filled in, so it can simply be retried. The store is asked again here
      // because the write went through Stash's client, not the plugin's — the
      // card marks and the title buttons read it, and would otherwise keep
      // showing the state the update just changed.
      return observable.map((value) => {
        pending = "";
        void refreshEntityStates();
        return value;
      });
    }
  );
  client.setLink(Link.from([interceptor, previous]));
  linkInstalled = true;
}

// ──────────────────────────────── Startup ────────────────────────────────

let observer: MutationObserver | null = null;

export function installBulkStateRow(): void {
  if (typeof window === "undefined" || observer) return;
  observer = new MutationObserver(scan);
  observer.observe(document.body ?? document.documentElement, {
    childList: true,
    subtree: true,
  });
  scan();
}
