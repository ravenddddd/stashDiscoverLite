/**
 * The scene modal's action row: re-sync, search Jackett, ignore.
 *
 * Rendered by the modal frame in its footer, so the buttons are Stash's own
 * `.btn` variants and the theme paints them. All of them act on the scene the
 * modal was opened for; the only shared state is `search-state`'s `loading` —
 * the search runs in the panel, and its button says so here.
 *
 * Opening the scene on its source is the source row's stash-id pill, not a
 * button here: the same link in two places just duplicated the action.
 */
import { t } from "@/lib/i18n";
import {
  Button,
  Icon,
  faBan,
  faMagnifyingGlass,
  faRotate,
  faStar,
} from "@/native/stash";
import { React } from "@/ui/react";
import { useModalSearch } from "../search-state";

export interface SceneActionHandlers {
  search(): void;
  ignore(): void;
  /** Mark the scene as wanted, or take the mark off. */
  want(): void;
  /** Whether the scene carries the wanted mark now (the button's start). */
  wanted(): boolean;
  /** Re-reads the scene from the box and updates the catalog and the modal. */
  refresh(): Promise<void> | void;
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
    <Button
      variant={armed ? "danger" : "secondary"}
      className="sdr-ban-btn"
      data-armed={armed ? "1" : undefined}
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
    </Button>
  );
}

/** The want toggle: a star, filled while the scene is on the wanted list. */
function WantButton(): unknown {
  const [wanted, setWanted] = React.useState(() => handlers?.wanted() ?? false);
  const label = wanted ? t("modal.wanted") : t("modal.want");
  return (
    <Button
      variant={wanted ? "primary" : "secondary"}
      className="sdr-want-btn"
      aria-pressed={wanted}
      aria-label={label}
      onClick={() => {
        handlers?.want();
        setWanted((current) => !current);
      }}
    >
      <span className="sdr-dp-bico">
        <Icon icon={faStar} />
      </span>
      <span>{label}</span>
    </Button>
  );
}

export function SceneActions(): unknown {
  const searching = useModalSearch((state) => state.loading);
  const [refreshing, setRefreshing] = React.useState(false);

  const refresh = () => {
    if (refreshing) return;
    setRefreshing(true);
    Promise.resolve(handlers?.refresh()).finally(() => setRefreshing(false));
  };

  return (
    <div className="sdr-modal-acts">
      <Button
        variant="secondary"
        className="sdr-refresh-btn"
        disabled={refreshing}
        aria-label={t("modal.refresh")}
        onClick={refresh}
      >
        <span
          className="sdr-refresh-icon"
          data-busy={refreshing ? "1" : undefined}
        >
          <Icon icon={faRotate} />
        </span>
        <span className="sdr-dp-btxt" data-sdr-lbl="">
          {t("modal.refresh")}
        </span>
      </Button>

      <Button
        variant="primary"
        disabled={searching}
        onClick={() => handlers?.search()}
      >
        <span className="sdr-dp-bico">
          <Icon icon={faMagnifyingGlass} />
        </span>
        <span className="sdr-dp-btxt" data-sdr-lbl="">
          {searching ? t("search.searching") : t("search.searchResources")}
        </span>
      </Button>

      <WantButton />
      <IgnoreButton />
    </div>
  );
}
