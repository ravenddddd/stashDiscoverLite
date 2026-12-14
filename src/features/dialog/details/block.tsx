/**
 * The scene dialog's metadata block, React-owned.
 *
 * The dialog's body renders it; the controller publishes the scene and its
 * detail as they arrive. Performer cards are the native port and open the
 * plugin's performer page through the registered handler.
 */
import { lookupPerformers } from "@/data/performer-links";
import { lookupStudios } from "@/data/studio-links";
import { lookupTags } from "@/data/tag-links";
import { formatDuration } from "@/lib/format";
import { t } from "@/lib/i18n";
import { localImage } from "@/lib/image-cache";
import {
  appUrl,
  discoverPerformerPath,
  discoverStudioPath,
  discoverTagPath,
} from "@/lib/url";
import { PerformerCard } from "@/native/components/Performers/PerformerCard";
import { StashIdPill } from "@/native/components/Shared/StashIdPill";
import { StudioCard } from "@/native/components/Studios/StudioCard";
import { Badge, Icon, faCloud, faEyeSlash, faRss } from "@/native/stash";
import type { EntityState } from "@/features/entity/state/api";
import { useKnownEntityStates } from "@/features/entity/state/hooks";
import { React } from "@/ui/react";
import { groupSceneUrls } from "./link-groups";
import { hasHorizontalOverflow } from "../scroll";
import {
  detailsHandlers,
  entityStateIn,
  useDetails,
  type DetailPerformer,
} from "./state";
import { useLocalLinks } from "./use-local-links";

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
      overflow: hasHorizontalOverflow(row),
      start: row.scrollLeft <= 2,
      end: row.scrollLeft + row.clientWidth >= row.scrollWidth - 2,
    });
  };

  React.useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    update();
    // The row's width changes with its container (the dialog, a sidebar);
    // observing it catches those, where a window resize alone did not.
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    observer?.observe(row);
    if (!observer) window.addEventListener("resize", update);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
    };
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
            aria-label={t("native.pagination.previous")}
            onClick={() => page(-1)}
          >
            <span className="sdl-chevron sdl-chevron-prev" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="sdl-performer-row-nav sdl-performer-row-next"
            disabled={nav.end}
            aria-label={t("native.pagination.next")}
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
          ? "sdl.subscription.subscribed"
          : "sdl.subscription.ignored"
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
          title={localId ? undefined : t("sdl.general.notInLibrary")}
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

/**
 * The box list resolved against the library, one entry per local record.
 *
 * Two box entities the library merged into one local record are the same
 * entity, so the second is dropped. `merge` folds the local facts into the
 * box row; a miss keeps the box row as it came.
 */
function resolveLinked<T, L extends { id: string }>(
  items: readonly T[],
  links: ReadonlyMap<string, L>,
  keyOf: (item: T) => string,
  merge: (item: T, local: L | undefined) => T
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const key = keyOf(item);
    const local = links.get(key);
    const unique = local?.id ? `local:${local.id}` : `box:${key}`;
    if (seen.has(unique)) continue;
    seen.add(unique);
    out.push(merge(item, local));
  }
  return out;
}

export function DialogDetails(): unknown {
  const current = useDetails((state) => state);
  const scene = current.scene;
  const endpoint = String(current.item.endpoint ?? "");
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
  const performerIds = React.useMemo(
    () =>
      boxPerformers
        .map((performer) => String(performer.id ?? ""))
        .filter(Boolean),
    [boxPerformers]
  );
  // Which box performers are already in the library. Until the answer lands,
  // the cards keep the box's data and behave as before.
  const links = useLocalLinks(endpoint, performerIds, lookupPerformers);
  // One entry per local record: two box performers the library merged into
  // one local performer are the same person, shown once.
  const performers = resolveLinked(
    boxPerformers,
    links,
    (performer) => String(performer.id ?? performer.name),
    (performer, local) => {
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
    }
  );

  const boxTags = React.useMemo(() => scene.tags ?? [], [scene.tags]);
  const tagIds = React.useMemo(
    () => boxTags.map((tag) => String(tag.id ?? "")).filter(Boolean),
    [boxTags]
  );
  const tagLinks = useLocalLinks(endpoint, tagIds, lookupTags);
  // The same resolution for tags: a linked tag takes the local name and
  // links in-app; the rest keep the box name and point at the box.
  const tags = resolveLinked(
    boxTags,
    tagLinks,
    (tag) => String(tag.id ?? tag.name),
    (tag, local) =>
      local ? { ...tag, name: local.name || tag.name, localId: local.id } : tag
  );

  // The scene's studio, resolved against the library: a linked studio opens
  // its local page and carries no source marker; a source-only one keeps the
  // box's name and opens the box studio page.
  const studioBoxId = String(scene.studio?.id ?? "");
  const studioIds = React.useMemo(
    () => (studioBoxId ? [studioBoxId] : []),
    [studioBoxId]
  );
  const studioLinks = useLocalLinks(endpoint, studioIds, lookupStudios);
  const localStudio = studioBoxId ? studioLinks.get(studioBoxId) : undefined;
  const studioName = localStudio?.name || scene.studio?.name || "";

  const linkGroups = React.useMemo(
    () => groupSceneUrls(scene.urls, t("sdl.dialog.details.linkGroup.other")),
    [scene.urls]
  );

  return (
    <div className="sdl-detail-rows">
      <div className="sdl-detail-row">
        <div className="detail-group sdl-detail-group">
          {/* The five cells below always render, empty or not: the grid keeps
              its columns, and a missing value reads as "the source has none"
              rather than as a field this page never shows. */}
          <MetaItem label={t("native.scene_code")} value={scene.code ?? ""} />
          <MetaItem label={t("native.date")} value={scene.release_date ?? ""} />
          {scene.production_date ? (
            <MetaItem
              label={t("native.production_date")}
              value={scene.production_date}
            />
          ) : null}
          <MetaItem
            label={t("native.duration")}
            value={scene.duration ? formatDuration(scene.duration) : ""}
          />
          <MetaItem label={t("native.director")} value={scene.director ?? ""} />
        </div>
      </div>

      {studioName || performers.length ? (
        <div className="sdl-detail-row">
          <div className="sdl-media-block">
            {studioName ? (
              <div className="sdl-media-col sdl-media-studio">
                <span className="detail-item-title">{t("native.studio")}</span>
                <StudioCard
                  studio={{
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
                <span className="detail-item-title">
                  {t("native.performers")}
                </span>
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
                    detailsHandlers()?.onPerformer(current.item, performer)
                  }
                />
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {tags.some((tag) => tag?.name) ? (
        <Row label={t("native.tags")}>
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
        <Row label={t("native.details")}>
          <div className="sdl-synopsis-text">{scene.details}</div>
        </Row>
      ) : null}

      {current.item.boxName ? (
        <Row label={t("native.stash_ids")}>
          <StashIdPill
            endpoint={String(current.item.endpoint ?? "")}
            endpointName={String(current.item.boxName)}
            stashId={String(scene.id ?? "")}
          />
        </Row>
      ) : null}

      {linkGroups.length ? (
        <Row label={t("native.urls")}>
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
