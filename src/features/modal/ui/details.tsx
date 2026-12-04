/**
 * The scene modal's metadata block, React-owned.
 *
 * Mounted into the modal's details section by `main.ts`; the detail request
 * arrives later and republishes the store. The performer pills open the
 * floating avatar card, which is still DOM and is handed the pill element.
 */
import { lookupPerformers, type LocalPerformer } from "@/data/performer-links";
import { lookupStudios, type LocalStudio } from "@/data/studio-links";
import { lookupTags, type LocalTag } from "@/data/tag-links";
import { formatDuration } from "@/lib/format";
import { t, tn } from "@/lib/i18n";
import { localImage } from "@/lib/image-cache";
import {
  appUrl,
  discoverPerformerPath,
  discoverStudioPath,
  discoverTagPath,
} from "@/lib/url";
import { groupSceneUrls } from "../link-groups";
import { PerformerCard } from "@/native/PerformerCard";
import { StashIdPill } from "@/native/StashIdPill";
import { StudioCard } from "@/native/StudioCard";
import { Badge, Icon, faBox, faCloud, faEyeSlash, faRss } from "@/native/stash";
import { React } from "@/ui/react";
import { create } from "zustand";
import {
  type EntityKind,
  type EntityState,
  entityStateKey,
} from "@/features/entity/entity-state-api";
import { useKnownEntityStates } from "@/features/entity/use-entity-state";

export interface DetailPerformer {
  id?: string | number;
  name?: string | null;
  gender?: string | null;
  birth_date?: string | null;
  country?: string | null;
  images?: Array<{ url?: string | null }> | null;
  /** Set when the box performer is linked to a local library performer. */
  localId?: string;
  /** The local record's subscribed/ignored state, when it has one. */
  state?: EntityState | null;
}

/**
 * One entity's state out of the shared map, by local id.
 *
 * The dialog's entities are identified by their box ids; the state lives on
 * the local record, so a row without a `localId` has none (it shows the cloud
 * instead).
 */
export function entityStateIn(
  states: ReadonlyMap<string, EntityState>,
  kind: EntityKind,
  localId: string | null | undefined
): EntityState | null {
  return localId ? (states.get(entityStateKey(kind, localId)) ?? null) : null;
}

const EMPTY_LINKS = new Map<string, LocalPerformer>();
const EMPTY_TAGS = new Map<string, LocalTag>();
const EMPTY_STUDIOS = new Map<string, LocalStudio>();

interface DetailScene {
  id?: string | number;
  title?: string | null;
  code?: string | null;
  release_date?: string | null;
  production_date?: string | null;
  duration?: number | null;
  director?: string | null;
  studio?: {
    id?: string;
    name?: string | null;
    image?: string | null;
  } | null;
  performers?: Array<{ performer?: DetailPerformer | null }> | null;
  tags?: Array<{
    id?: string;
    name?: string | null;
    /** Set when the box tag is linked to a local tag. */
    localId?: string;
  }> | null;
  details?: string | null;
  urls?: Array<{
    url?: string | null;
    site?: {
      name?: string | null;
      icon?: string | null;
      icon_local?: string | null;
      category?: {
        name?: string | null;
        sort_order?: number | null;
      } | null;
    } | null;
  }> | null;
}

interface DetailItem {
  boxName?: string;
  /** The source, for links back to its tag pages. */
  endpoint?: string;
  /** owned | wanted | ignored | none, from the catalog row. */
  state?: string;
}

interface DetailsState {
  item: DetailItem;
  scene: DetailScene;
  revision: number;
}

export interface DetailsHandlers {
  /** Opens the local performer page when `localId` is set, else the source. */
  onPerformer(item: unknown, performer: DetailPerformer): void;
  toast(text: string, options?: Record<string, unknown>): void;
}

interface DetailsStore extends DetailsState {
  publish(item: unknown, scene: unknown): void;
}

const useDetails = create<DetailsStore>((set, get) => ({
  item: {},
  scene: {},
  revision: 0,
  publish(item, scene) {
    set({
      item: (item ?? {}) as DetailItem,
      scene: (scene ?? {}) as DetailScene,
      revision: get().revision + 1,
    });
  },
}));

let handlers: DetailsHandlers | null = null;

export function setModalDetailsHandlers(next: DetailsHandlers): void {
  handlers = next;
}

export function setModalDetails(item: unknown, scene: unknown): void {
  useDetails.getState().publish(item, scene);
}

/**
 * A horizontal row of native performer cards. When the row overflows, the two
 * arrows page it; they are hidden entirely when every card fits.
 */
function PerformerRow(props: {
  performers: DetailPerformer[];
  ageFromDate: string;
  /** The card's real destination, for middle and modified clicks. */
  href?(performer: DetailPerformer): string;
  onOpen(performer: DetailPerformer): void;
}): unknown {
  const rowRef = React.useRef<HTMLDivElement | null>(null);
  const [nav, setNav] = React.useState({
    overflow: false,
    start: true,
    end: true,
  });

  const update = () => {
    const row = rowRef.current;
    if (!row) return;
    setNav({
      overflow: row.scrollWidth > row.clientWidth + 2,
      start: row.scrollLeft <= 2,
      end: row.scrollLeft + row.clientWidth >= row.scrollWidth - 2,
    });
  };

  React.useEffect(() => {
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [props.performers.length]);

  const page = (delta: number) => {
    const row = rowRef.current;
    if (!row) return;
    row.scrollBy({ left: delta * row.clientWidth * 0.8, behavior: "smooth" });
  };

  return (
    <div className="sdl-performer-row-wrap">
      <div className="sdl-performer-row" ref={rowRef} onScroll={update}>
        {props.performers.map((performer) => (
          <PerformerCard
            key={String(performer.id ?? performer.name)}
            performer={{
              id: performer.id,
              name: performer.name,
              gender: performer.gender,
              image: performer.images?.[0]?.url ?? "",
              birthDate: performer.birth_date,
              country: performer.country,
            }}
            ageFromDate={props.ageFromDate}
            url={props.href?.(performer) || undefined}
            showSourceBadge={!performer.localId}
            titleState={performer.state ?? null}
            onOpen={() => props.onOpen(performer)}
          />
        ))}
      </div>
      {nav.overflow ? (
        <>
          <button
            type="button"
            className="sdl-performer-row-nav sdl-performer-row-prev"
            disabled={nav.start}
            aria-label={t("detail.previousPerformers")}
            onClick={() => page(-1)}
          >
            <span className="sdl-chevron sdl-chevron-prev" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="sdl-performer-row-nav sdl-performer-row-next"
            disabled={nav.end}
            aria-label={t("detail.nextPerformers")}
            onClick={() => page(1)}
          >
            <span className="sdl-chevron sdl-chevron-next" aria-hidden="true" />
          </button>
        </>
      ) : null}
    </div>
  );
}

/** Stash's own tag chip: `tag-item tag-link` badge. Linked tags open their
 * local page; the rest open the source and carry a small cloud. */
function TagChip(props: {
  tag: { id?: string; name?: string | null; localId?: string };
  endpoint: string;
  /** The local tag's state, drawn where the source cloud would be. */
  state?: EntityState | null;
}): unknown {
  const name = props.tag.name ?? "";
  const id = props.tag.id ?? "";
  const localId = props.tag.localId;
  const stateTitle = props.state
    ? t(
        props.state === "subscribed"
          ? "sub.mark.subscribed"
          : "sub.mark.ignored"
      )
    : "";
  // Always the plugin's tag page: the box id is what it is keyed by, and a
  // local tag's page is one pill away on it.
  const href =
    id && props.endpoint ? appUrl(discoverTagPath(id, props.endpoint)) : "";
  return (
    <Badge variant="secondary" className="tag-item tag-link">
      {href ? (
        <a
          className="sdl-tag-source-link"
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          title={localId ? undefined : t("detail.notInLibrary")}
        >
          {props.state ? (
            <span title={stateTitle} aria-label={stateTitle}>
              <Icon
                className="sdl-tag-source-icon"
                icon={props.state === "subscribed" ? faRss : faEyeSlash}
              />
            </span>
          ) : localId ? null : (
            <Icon className="sdl-tag-source-icon" icon={faCloud} />
          )}
          {name}
        </a>
      ) : (
        <span>{name}</span>
      )}
    </Badge>
  );
}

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
    <div className="sdl-detail-row">
      <span className="detail-item-title">{props.label}</span>
      <span className="detail-item-value">{props.children}</span>
    </div>
  );
}

export function ModalDetails(): unknown {
  const current = useDetails((state) => state);
  const [localLinks, setLocalLinks] = React.useState<{
    endpoint: string;
    byId: Map<string, LocalPerformer>;
  }>({ endpoint: "", byId: EMPTY_LINKS });
  const [localTags, setLocalTags] = React.useState<{
    endpoint: string;
    byId: Map<string, LocalTag>;
  }>({ endpoint: "", byId: EMPTY_TAGS });
  const [localStudios, setLocalStudios] = React.useState<{
    endpoint: string;
    byId: Map<string, LocalStudio>;
  }>({ endpoint: "", byId: EMPTY_STUDIOS });
  const scene = current.scene;
  const endpoint = String(current.item.endpoint ?? "");
  // The row's display state; an owned scene leaves its raw decision alone.
  const owned = current.item.state === "owned";
  // One read of the session's states; the dialog lists several entities and
  // must not ask the server once per row (see `useKnownEntityStates`).
  const knownStates = useKnownEntityStates();

  const boxPerformers = React.useMemo(
    () =>
      (scene.performers ?? [])
        .map((entry) => entry?.performer)
        .filter((entry): entry is DetailPerformer => !!entry?.name),
    [scene.performers]
  );

  // Which box performers are already in the library. Until the answer lands,
  // the cards keep the box's data and behave as before.
  React.useEffect(() => {
    const ids = boxPerformers
      .map((performer) => String(performer.id ?? ""))
      .filter(Boolean);
    if (!endpoint || !ids.length) return;
    let live = true;
    lookupPerformers(endpoint, ids).then((byId) => {
      if (live) setLocalLinks({ endpoint, byId });
    });
    return () => {
      live = false;
    };
  }, [endpoint, boxPerformers]);

  const links =
    localLinks.endpoint === endpoint ? localLinks.byId : EMPTY_LINKS;
  // One entry per local record: two box performers the library merged into
  // one local performer are the same person, shown once.
  const seenPerformers = new Set<string>();
  const performers = boxPerformers
    .filter((performer) => {
      const local = links.get(String(performer.id ?? ""));
      const key = local?.id
        ? `local:${local.id}`
        : `box:${performer.id ?? performer.name}`;
      if (seenPerformers.has(key)) return false;
      seenPerformers.add(key);
      return true;
    })
    .map((performer) => {
      const local = links.get(String(performer.id ?? ""));
      const state = entityStateIn(knownStates, "performer", local?.id);
      if (!local) return { ...performer, state };
      return {
        ...performer,
        localId: local.id,
        name: local.name || performer.name,
        gender: local.gender || performer.gender,
        birth_date: local.birth_date || performer.birth_date,
        country: local.country || performer.country,
        images: local.image_path
          ? [{ url: local.image_path }]
          : performer.images,
        state,
      };
    });

  // The same resolution for tags: a linked tag takes the local name and
  // links in-app; the rest keep the box name and point at the box.
  const boxTags = React.useMemo(() => scene.tags ?? [], [scene.tags]);

  React.useEffect(() => {
    const ids = boxTags.map((tag) => String(tag.id ?? "")).filter(Boolean);
    if (!endpoint || !ids.length) return;
    let live = true;
    lookupTags(endpoint, ids).then((byId) => {
      if (live) setLocalTags({ endpoint, byId });
    });
    return () => {
      live = false;
    };
  }, [endpoint, boxTags]);

  const tagLinks =
    localTags.endpoint === endpoint ? localTags.byId : EMPTY_TAGS;
  // The same one-entry-per-local-record rule as the performers.
  const seenTags = new Set<string>();
  const tags = boxTags
    .filter((tag) => {
      const local = tagLinks.get(String(tag.id ?? ""));
      const key = local?.id ? `local:${local.id}` : `box:${tag.id ?? tag.name}`;
      if (seenTags.has(key)) return false;
      seenTags.add(key);
      return true;
    })
    .map((tag) => {
      const local = tagLinks.get(String(tag.id ?? ""));
      return local
        ? { ...tag, name: local.name || tag.name, localId: local.id }
        : tag;
    });

  // The scene's studio, resolved against the library: a linked studio opens
  // its local page and carries no source marker; a source-only one keeps the
  // box's name and opens the box studio page.
  const studioBoxId = String(scene.studio?.id ?? "");
  const studioLinks =
    localStudios.endpoint === endpoint ? localStudios.byId : EMPTY_STUDIOS;
  const localStudio = studioBoxId ? studioLinks.get(studioBoxId) : undefined;
  const studioName = localStudio?.name || scene.studio?.name || "";

  React.useEffect(() => {
    if (!endpoint || !studioBoxId) return;
    let live = true;
    lookupStudios(endpoint, [studioBoxId]).then((byId) => {
      if (live) setLocalStudios({ endpoint, byId });
    });
    return () => {
      live = false;
    };
  }, [endpoint, studioBoxId]);

  const linkGroups = React.useMemo(
    () => groupSceneUrls(scene.urls, t("detail.otherLinks")),
    [scene.urls]
  );

  return (
    <div className="sdl-detail-rows">
      {owned ? (
        <div className="sdl-detail-row">
          <Badge variant="secondary" className="sdl-owned-badge">
            <Icon icon={faBox} /> {t("dp.filter.owned")}
          </Badge>
        </div>
      ) : null}
      <div className="sdl-detail-row">
        <div className="detail-group sdl-detail-group">
          {/* The five cells below always render, empty or not: the grid keeps
              its columns, and a missing value reads as "the source has none"
              rather than as a field this page never shows. */}
          <MetaItem label={tn("scene_code")} value={scene.code ?? ""} />
          <MetaItem
            label={t("detail.releaseDate")}
            value={scene.release_date ?? ""}
          />
          {scene.production_date ? (
            <MetaItem
              label={tn("production_date")}
              value={scene.production_date}
            />
          ) : null}
          <MetaItem
            label={tn("duration")}
            value={scene.duration ? formatDuration(scene.duration) : ""}
          />
          <MetaItem label={tn("director")} value={scene.director ?? ""} />
        </div>
      </div>

      {studioName || performers.length ? (
        <div className="sdl-detail-row">
          <div className="sdl-media-block">
            {studioName ? (
              <div className="sdl-media-col sdl-media-studio">
                <span className="detail-item-title">{tn("studio")}</span>
                <StudioCard
                  studio={{
                    id: studioBoxId,
                    name: studioName,
                    image: scene.studio?.image,
                  }}
                  url={
                    studioBoxId
                      ? appUrl(discoverStudioPath(studioBoxId, endpoint))
                      : undefined
                  }
                  sourceOnly={!localStudio}
                  titleState={entityStateIn(
                    knownStates,
                    "studio",
                    localStudio?.id
                  )}
                  onOpen={
                    studioBoxId
                      ? () =>
                          window.open(
                            appUrl(discoverStudioPath(studioBoxId, endpoint)),
                            "_blank",
                            "noopener,noreferrer"
                          )
                      : undefined
                  }
                />
              </div>
            ) : null}
            {performers.length ? (
              <div className="sdl-media-col sdl-media-performers">
                <span className="detail-item-title">{tn("performers")}</span>
                <PerformerRow
                  performers={performers}
                  ageFromDate={String(
                    scene.production_date || scene.release_date || ""
                  )}
                  href={(performer) =>
                    performer.id && endpoint
                      ? appUrl(
                          discoverPerformerPath(String(performer.id), endpoint)
                        )
                      : ""
                  }
                  onOpen={(performer) =>
                    handlers?.onPerformer(current.item, performer)
                  }
                />
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {tags.some((tag) => tag?.name) ? (
        <Row label={tn("tags")}>
          <div className="sdl-pill-row">
            {tags
              .filter((tag) => tag?.name)
              .map((tag, index) => (
                <TagChip
                  key={`${tag.id ?? tag.name}-${index}`}
                  tag={tag}
                  endpoint={endpoint}
                  state={entityStateIn(knownStates, "tag", tag.localId)}
                />
              ))}
          </div>
        </Row>
      ) : null}

      {scene.details ? (
        <Row label={tn("details")}>
          <div className="sdl-synopsis-text">{scene.details}</div>
        </Row>
      ) : null}

      {current.item.boxName ? (
        <Row label={t("detail.source")}>
          <StashIdPill
            endpoint={String(current.item.endpoint ?? "")}
            endpointName={String(current.item.boxName)}
            stashId={String(scene.id ?? "")}
          />
        </Row>
      ) : null}

      {linkGroups.length ? (
        <Row label={tn("urls")}>
          <div className="sdl-link-groups">
            {linkGroups.map((group) => (
              <div key={group.name} className="sdl-link-group">
                <span className="sdl-link-group-title">{group.name}</span>
                <div className="sdl-link-chips">
                  {group.items.map((item, index) => (
                    <Badge
                      key={`${item.url}-${index}`}
                      variant="secondary"
                      className="tag-item tag-link"
                    >
                      <a
                        className="sdl-link-chip"
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={item.url}
                      >
                        {item.icon ? (
                          <img
                            className="sdl-link-icon"
                            src={localImage(item.icon) || item.icon}
                            alt=""
                            loading="lazy"
                          />
                        ) : null}
                        {item.site}
                      </a>
                    </Badge>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Row>
      ) : null}
    </div>
  );
}
