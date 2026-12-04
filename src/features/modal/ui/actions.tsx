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
import { DECISION_EVENT } from "@/constants";
import { isOwnedScene } from "@/data/scenes";
import { t } from "@/lib/i18n";
import { appUrl } from "@/lib/url";
import { integrationsOf } from "@/config/integrations";
import {
  Button,
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
  faArrowUpRightFromSquare,
  Icon,
  faEyeSlash,
  faMagnifyingGlass,
  faRotate,
  faStar,
} from "@/native/stash";
import { usePluginSettings } from "@/ui/use-plugin-settings";
import { React } from "@/ui/react";
import { modalState } from "../modal-state";
import { useOwnedScenes, type LocalScene } from "./owned-scenes";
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
  // An owned scene has no want/ignore action: the card and the dialog both
  // leave the library's own state in charge.
  if (isOwnedScene(modalState.modal)) return;
  if (action === "want") handlers?.want();
  else handlers?.ignore();
}

/** One local scene as the open-in-Stash menu names it. */
function localSceneLabel(scene: LocalScene): string {
  const name = scene.code || scene.title || `#${scene.id}`;
  const parts = [name];
  if (scene.height > 0) parts.push(`${scene.height}p`);
  const size = sizeLabel(scene.size);
  if (size) parts.push(size);
  return parts.join(" · ");
}

function sizeLabel(bytes: number): string {
  if (!bytes || bytes < 0) return "";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

function openLocalScene(id: string): void {
  if (!id) return;
  window.open(
    appUrl(`/scenes/${encodeURIComponent(id)}`),
    "_blank",
    "noopener,noreferrer"
  );
}

/**
 * "Open in Stash": one local record, or a menu when the same box id has
 * several. The query is the only place the dialog learns their ids.
 */
function OpenLocalScene(props: { scenes: LocalScene[] }): unknown {
  if (!props.scenes.length) return null;
  const label = t("modal.openInStash");
  if (props.scenes.length === 1) {
    return (
      <Button
        variant="secondary"
        className="sdl-open-stash-btn"
        aria-label={label}
        onClick={() => openLocalScene(props.scenes[0]?.id ?? "")}
      >
        <span className="sdl-dp-bico">
          <Icon icon={faArrowUpRightFromSquare} />
        </span>
        <span className="sdl-dp-btxt" data-sdl-lbl="">
          {label}
        </span>
      </Button>
    );
  }
  return (
    <Dropdown className="sdl-open-stash">
      <DropdownToggle
        variant="secondary"
        id="sdl-open-stash-toggle"
        title={label}
        aria-label={label}
      >
        <Icon icon={faArrowUpRightFromSquare} />
        <span className="sdl-dp-btxt" data-sdl-lbl="">
          {label}
        </span>
      </DropdownToggle>
      <DropdownMenu>
        {props.scenes.map((scene) => (
          <DropdownItem key={scene.id} onClick={() => openLocalScene(scene.id)}>
            {localSceneLabel(scene)}
          </DropdownItem>
        ))}
      </DropdownMenu>
    </Dropdown>
  );
}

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
      className="sdl-ban-btn"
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
      <span className="sdl-dp-banico">
        <Icon icon={faEyeSlash} />
      </span>
      <span>{label}</span>
    </Button>
  );
}

/**
 * The want toggle: a star, filled while the scene is on the wanted list.
 *
 * Like the ignore button, a scene that is not wanted arms on the first press
 * and confirms on the second; one that is already wanted takes a single press
 * to come off.
 */
function WantButton(): unknown {
  const [wanted, setWanted] = React.useState(() => handlers?.wanted() ?? false);
  const [armed, setArmed] = React.useState(false);
  // A shortcut (or any other writer) changes the decision without this
  // button's click; re-read so the row never shows the previous scene's state.
  React.useEffect(() => {
    const sync = (): void => {
      setWanted(handlers?.wanted() ?? false);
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

  const label = wanted
    ? t("modal.wanted")
    : armed
      ? t("modal.want.confirm")
      : t("modal.want");
  return (
    <Button
      variant={wanted || armed ? "primary" : "secondary"}
      className="sdl-want-btn"
      data-armed={armed ? "1" : undefined}
      aria-pressed={wanted}
      aria-label={label}
      onClick={() => {
        if (wanted) {
          setWanted(false);
          handlers?.want();
          return;
        }
        if (!armed) {
          setArmed(true);
          return;
        }
        setArmed(false);
        setWanted(true);
        handlers?.want();
      }}
    >
      <span className="sdl-dp-bico">
        <Icon icon={faStar} />
      </span>
      <span>{label}</span>
    </Button>
  );
}

export function SceneActions(): unknown {
  // An owned scene is a library fact: the acquisition half of the row has
  // nothing to do, and the way out is Stash's own page.
  const owned = isOwnedScene(modalState.modal);
  const { scenes } = useOwnedScenes(owned ? modalState.modal : null);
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
    <div className="sdl-modal-acts">
      <Button
        variant="secondary"
        className="sdl-refresh-btn"
        disabled={refreshing}
        aria-label={t("modal.refresh")}
        onClick={refresh}
      >
        <span
          className="sdl-refresh-icon"
          data-busy={refreshing ? "1" : undefined}
        >
          <Icon icon={faRotate} />
        </span>
        <span className="sdl-dp-btxt" data-sdl-lbl="">
          {t("modal.refresh")}
        </span>
      </Button>

      {owned ? (
        <OpenLocalScene scenes={scenes} />
      ) : (
        <>
          {showSearch ? (
            <Button
              variant="primary"
              disabled={searching}
              onClick={() => handlers?.search()}
            >
              <span className="sdl-dp-bico">
                <Icon icon={faMagnifyingGlass} />
              </span>
              <span className="sdl-dp-btxt" data-sdl-lbl="">
                {searching
                  ? t("search.searching")
                  : t("search.searchResources")}
              </span>
            </Button>
          ) : null}

          <WantButton />
          <IgnoreButton />
        </>
      )}
    </div>
  );
}
