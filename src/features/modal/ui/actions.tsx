/**
 * The scene modal's action row: open on the source, search Jackett, ignore.
 *
 * Rendered by the modal frame in its footer, so the buttons are Stash's own
 * `.btn` variants and the theme paints them. All three act on the scene the
 * modal was opened for; the only shared state is `search-state`'s `loading` —
 * the search runs in the panel, and its button says so here.
 */
import { t } from "@/lib/i18n";
import {
  Icon,
  faArrowUpRightFromSquare,
  faBan,
  faMagnifyingGlass,
} from "@/native/stash";
import { React } from "@/ui/react";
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
      className={`btn sdr-ban-btn ${armed ? "btn-danger" : "btn-secondary"}`}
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
        className="btn btn-secondary"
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
        className="btn btn-primary"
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
