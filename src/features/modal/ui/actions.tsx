/**
 * The scene modal's action row: open on the source, search Jackett, ignore.
 *
 * All three act on the scene the modal was opened for; the row is rebuilt with
 * the modal, so the scene is a mount-time prop. The only shared state is
 * `search-state`'s `loading` — the search runs in the panel, and its button
 * says so here.
 */
import { t } from "@/lib/i18n";
import {
  Icon,
  faArrowUpRightFromSquare,
  faBan,
  faMagnifyingGlass,
} from "@/native/stash";
import { getReactDOMClient, hasReact, React } from "@/ui/react";
import { getModalSearchState, subscribeModalSearch } from "../search-state";

export interface SceneActionTarget {
  /** The fixed brand label, e.g. "StashDB". */
  label: string;
}

export interface SceneActionHandlers {
  open(): void;
  search(): void;
  ignore(): void;
}

let handlers: SceneActionHandlers | null = null;

export function setSceneActionHandlers(next: SceneActionHandlers): void {
  handlers = next;
}

/** The ignore button arms on the first press and confirms on the second. */
function IgnoreButton(): unknown {
  const [armed, setArmed] = React.useState(false);

  React.useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed]);

  return (
    <button
      type="button"
      className={`sdr-dp-btn solid sdr-dp-banbtn${armed ? " danger" : ""}`}
      data-armed={armed ? "1" : undefined}
      title={t("modal.ignore.title")}
      aria-label={t("modal.ignore.aria")}
      onClick={() => {
        if (!armed) {
          setArmed(true);
          return;
        }
        setArmed(false);
        handlers?.ignore();
      }}
    >
      <span className="sdr-dp-banico">
        <Icon icon={faBan} />
      </span>
      <span>{armed ? t("modal.ignore.confirm") : t("modal.ignore")}</span>
    </button>
  );
}

export function SceneActions(props: { target: SceneActionTarget }): unknown {
  const store = React.useSyncExternalStore(
    subscribeModalSearch,
    getModalSearchState,
    getModalSearchState
  );
  const searching = store.loading;

  return (
    <div className="sdr-modal-acts">
      <button
        type="button"
        className="sdr-dp-btn"
        data-sdr-open-btn=""
        title={t("modal.openOnSource.title")}
        onClick={() => handlers?.open()}
      >
        <span className="sdr-dp-btxt" data-sdr-lbl="">
          {props.target.label}
        </span>
        <span className="sdr-dp-bico sdr-dp-bico-trail">
          <Icon icon={faArrowUpRightFromSquare} />
        </span>
      </button>

      <button
        type="button"
        className="sdr-dp-btn tonal"
        disabled={searching}
        title={t("modal.search.title")}
        onClick={() => handlers?.search()}
      >
        <span className="sdr-dp-bico">
          <Icon icon={faMagnifyingGlass} />
        </span>
        <span className="sdr-dp-btxt" data-sdr-lbl="">
          {searching ? t("search.searching") : t("search.searchResources")}
        </span>
      </button>

      <IgnoreButton />
    </div>
  );
}

interface Root {
  render(node: unknown): void;
  unmount(): void;
}

let root: Root | null = null;

export function mountSceneActions(
  container: Element,
  target: SceneActionTarget
): void {
  unmountSceneActions();
  const client = getReactDOMClient();
  if (!client || !hasReact()) return;
  root = client.createRoot(container);
  root.render(React.createElement(SceneActions, { target }));
}

export function unmountSceneActions(): void {
  root?.unmount();
  root = null;
}
