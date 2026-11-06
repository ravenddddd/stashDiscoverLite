/**
 * The scene modal's metadata block, React-owned.
 *
 * Mounted into the modal's details section by `main.ts`; the detail request
 * arrives later and republishes the store. The performer pills open the
 * floating avatar card, which is still DOM and is handed the pill element.
 */
import { copyText } from "@/lib/dom";
import { formatDuration } from "@/lib/format";
import { t } from "@/lib/i18n";
import { getReactDOMClient, hasReact, React } from "@/ui/react";

export interface DetailPerformer {
  id?: string | number;
  name?: string | null;
  gender?: string | null;
}

interface DetailScene {
  title?: string | null;
  code?: string | null;
  release_date?: string | null;
  production_date?: string | null;
  duration?: number | null;
  director?: string | null;
  studio?: { name?: string | null } | null;
  performers?: Array<{ performer?: DetailPerformer | null }> | null;
  tags?: Array<{ name?: string | null }> | null;
  details?: string | null;
  urls?: Array<{
    url?: string | null;
    site?: { name?: string | null } | null;
  }> | null;
}

interface DetailItem {
  boxName?: string;
}

interface DetailsState {
  item: DetailItem;
  scene: DetailScene;
  revision: number;
}

export interface DetailsHandlers {
  /** The still-DOM floating avatar card, positioned from the clicked pill. */
  onPerformer(pill: HTMLElement, item: unknown, performer: unknown): void;
  toast(text: string): void;
}

let state: DetailsState = { item: {}, scene: {}, revision: 0 };
let handlers: DetailsHandlers | null = null;
const listeners = new Set<() => void>();

export function setModalDetailsHandlers(next: DetailsHandlers): void {
  handlers = next;
}

export function getModalDetails(): DetailsState {
  return state;
}

export function subscribeModalDetails(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setModalDetails(item: unknown, scene: unknown): void {
  state = {
    item: (item ?? {}) as DetailItem,
    scene: (scene ?? {}) as DetailScene,
    revision: state.revision + 1,
  };
  for (const listener of listeners) listener();
}

function genderClass(gender: string | null | undefined): string {
  switch (String(gender || "").toUpperCase()) {
    case "FEMALE":
      return "pf-f";
    case "MALE":
      return "pf-m";
    case "TRANSGENDER_FEMALE":
      return "pf-tf";
    case "TRANSGENDER_MALE":
      return "pf-tm";
    default:
      return "";
  }
}

/** Stash's own detail-item layout: a bold muted label above the value. */
function MetaItem(props: { label: string; value: string }): unknown {
  return (
    <div className="detail-item">
      <span className="detail-item-title">{props.label}</span>
      <span className="detail-item-value">{props.value}</span>
    </div>
  );
}

function Row(props: { label: string; children: unknown }): unknown {
  return (
    <div className="sdr-detail-row">
      <span className="detail-item-title">{props.label}</span>
      <span className="detail-item-value">{props.children}</span>
    </div>
  );
}

export function ModalDetails(): unknown {
  const current = React.useSyncExternalStore(
    subscribeModalDetails,
    getModalDetails,
    getModalDetails
  );
  const [copied, setCopied] = React.useState(false);
  const scene = current.scene;

  const copyCode = () => {
    if (!scene.code) return;
    copyText(scene.code).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 800);
      },
      () => handlers?.toast(t("detail.copyFailed"))
    );
  };

  const performers = (scene.performers ?? [])
    .map((entry) => entry?.performer)
    .filter((entry): entry is DetailPerformer => !!entry?.name);

  return (
    <>
      <div className="detail-group sdr-detail-group">
        {scene.code ? (
          <div
            className={
              "detail-item sdr-code-copyable" + (copied ? " sdr-copied" : "")
            }
            onClick={copyCode}
          >
            <span className="detail-item-title">{t("detail.code")}</span>
            <span className="detail-item-value">{scene.code}</span>
          </div>
        ) : null}
        {scene.release_date ? (
          <MetaItem
            label={t("detail.releaseDate")}
            value={scene.release_date}
          />
        ) : null}
        {scene.production_date ? (
          <MetaItem
            label={t("detail.productionDate")}
            value={scene.production_date}
          />
        ) : null}
        {scene.duration ? (
          <MetaItem
            label={t("detail.duration")}
            value={formatDuration(scene.duration)}
          />
        ) : null}
        {scene.director ? (
          <MetaItem label={t("detail.director")} value={scene.director} />
        ) : null}
        {scene.studio?.name ? (
          <MetaItem label={t("detail.studio")} value={scene.studio.name} />
        ) : null}
        <MetaItem
          label={t("detail.source")}
          value={String(current.item.boxName ?? "")}
        />
      </div>

      {performers.length ? (
        <Row label={t("detail.performers")}>
          <div className="sdr-pill-row">
            {performers.map((performer) => {
              const gcls = genderClass(performer.gender);
              return (
                <button
                  key={String(performer.id ?? performer.name)}
                  type="button"
                  className={
                    "btn btn-sm btn-secondary sdr-pill-performer" +
                    (gcls ? ` ${gcls}` : "")
                  }
                  title={performer.name ?? ""}
                  onClick={(event: {
                    stopPropagation(): void;
                    currentTarget: HTMLElement;
                  }) => {
                    event.stopPropagation();
                    handlers?.onPerformer(
                      event.currentTarget,
                      current.item,
                      performer
                    );
                  }}
                >
                  <span className="sdr-pill-text">{performer.name}</span>
                </button>
              );
            })}
          </div>
        </Row>
      ) : null}

      {(scene.tags ?? []).some((tag) => tag?.name) ? (
        <Row label={t("detail.tags")}>
          <div className="sdr-pill-row">
            {(scene.tags ?? [])
              .filter((tag) => tag?.name)
              .map((tag, index) => (
                <span
                  key={`${tag.name}-${index}`}
                  className="badge badge-secondary"
                >
                  {tag.name}
                </span>
              ))}
          </div>
        </Row>
      ) : null}

      {scene.details ? (
        <Row label={t("detail.synopsis")}>
          <div className="sdr-synopsis-text">{scene.details}</div>
        </Row>
      ) : null}

      {(scene.urls ?? []).some((url) => url?.url) ? (
        <Row label={t("detail.urls")}>
          <div style={{ marginTop: "4px" }}>
            {(scene.urls ?? [])
              .filter((url) => url?.url)
              .map((url, index) => (
                <a
                  key={`${url.url}-${index}`}
                  href={String(url.url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sdr-detail-link"
                  title={String(url.url)}
                >
                  {url.site?.name || url.url}
                </a>
              ))}
          </div>
        </Row>
      ) : null}
    </>
  );
}

interface Root {
  render(node: unknown): void;
  unmount(): void;
}

let root: Root | null = null;

export function mountModalDetails(container: Element): void {
  unmountModalDetails();
  const client = getReactDOMClient();
  if (!client || !hasReact()) return;
  root = client.createRoot(container);
  root.render(React.createElement(ModalDetails, null));
}

export function unmountModalDetails(): void {
  root?.unmount();
  root = null;
}
