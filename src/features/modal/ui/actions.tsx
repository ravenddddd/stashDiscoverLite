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
import { integrationsOf } from "@/lib/integrations";
import {
  Button,
  Icon,
  faBan,
  faMagnifyingGlass,
  faRotate,
  faStar,
} from "@/native/stash";
import { usePluginSettings } from "@/features/discover/use-plugin-settings";
import { React } from "@/ui/react";
import { setIndexerDown, useModalSearch } from "../search-state";

export interface SceneActionHandlers {
  search(): void;
  ignore(): void;
  /** Mark the scene as wanted, or take the mark off. */
  want(): void;
  /** Whether the scene carries the wanted mark now (the button's start). */
  wanted(): boolean;
  /** Whether the scene is on the ignore list now (the button's start). */
  ignored(): boolean;
  /** Re-reads the scene from the box and updates the catalog and the modal. */
  refresh(): Promise<void> | void;
}

let handlers: SceneActionHandlers | null = null;

export function setSceneActionHandlers(next: SceneActionHandlers): void {
  handlers = next;
}

/**
 * The keyboard shortcuts run the same actions the row's buttons do — a direct
 * call, so the ignore shortcut takes one press instead of the button's
 * two-press arming.
 */
export function runSceneAction(action: "want" | "ignore"): void {
  if (action === "want") handlers?.want();
  else handlers?.ignore();
}

/** A decision landed somewhere: the buttons re-read the truth above. */
export const DECISION_EVENT = "sdr:decision-changed";

/**
 * The ignore toggle.
 *
 * A scene that is not on the list arms on the first press and confirms on the
 * second; one that is already ignored says so and takes a single press to come
 * off. Both live states (armed, ignored) wear the warning colour, so the
 * button reads as "this is the destructive half of the row".
 */
function IgnoreButton(): unknown {
  const [ignored, setIgnored] = React.useState(
    () => handlers?.ignored() ?? false
  );
  const [armed, setArmed] = React.useState(false);
  // Same re-read as the want button: a shortcut can change this decision
  // behind the row's back.
  React.useEffect(() => {
    const sync = (): void => {
      setIgnored(handlers?.ignored() ?? false);
      setArmed(false);
    };
    window.addEventListener(DECISION_EVENT, sync);
    return () => window.removeEventListener(DECISION_EVENT, sync);
  }, []);

  React.useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed]);

  const label = ignored
    ? t("modal.ignored")
    : armed
      ? t("modal.ignore.confirm")
      : t("modal.ignore");

  return (
    <Button
      variant={ignored || armed ? "warning" : "secondary"}
      className="sdr-ban-btn"
      data-armed={armed ? "1" : undefined}
      aria-pressed={ignored}
      aria-label={label}
      onClick={() => {
        if (ignored) {
          setIgnored(false);
          handlers?.ignore();
          return;
        }
        if (!armed) {
          setArmed(true);
          return;
        }
        setArmed(false);
        setIgnored(true);
        handlers?.ignore();
      }}
    >
      <span className="sdr-dp-banico">
        <Icon icon={faBan} />
      </span>
      <span>{label}</span>
    </Button>
  );
}

/** The want toggle: a star, filled while the scene is on the wanted list. */
function WantButton(): unknown {
  const [wanted, setWanted] = React.useState(() => handlers?.wanted() ?? false);
  // A shortcut (or any other writer) changes the decision without this
  // button's click; re-read so the row never shows the previous scene's state.
  React.useEffect(() => {
    const sync = (): void => {
      setWanted(handlers?.wanted() ?? false);
    };
    window.addEventListener(DECISION_EVENT, sync);
    return () => window.removeEventListener(DECISION_EVENT, sync);
  }, []);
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

  // The search button exists only when it can do something: Jackett is on
  // (the switch, or URL and key both present), and the last attempt did not
  // prove it unreachable. An empty settings map is "not loaded yet" and stays
  // optimistic, so a configured setup does not flash the button out.
  const settings = usePluginSettings();
  const jackettOn = Object.keys(settings).length
    ? integrationsOf(settings).indexer
    : true;
  const indexerDown = useModalSearch((state) => state.indexerDown);
  // Turning the integration back on is the way out; merely opening another
  // scene is not — the failure is remembered until something changes.
  const wasOn = React.useRef(jackettOn);
  React.useEffect(() => {
    if (jackettOn && !wasOn.current) setIndexerDown(false);
    wasOn.current = jackettOn;
  }, [jackettOn]);
  const showSearch = jackettOn && !indexerDown;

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

      {showSearch ? (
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
      ) : null}

      <WantButton />
      <IgnoreButton />
    </div>
  );
}
