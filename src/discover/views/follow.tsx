/**
 * The follow view: one row per followed performer, expanded on demand.
 *
 * A row's subtitle carries the new-release count; opening it shows the
 * performer's newest scenes. A performer the reader has also ignored is pulled
 * out into a bar at the top rather than vanishing — a silently missing row
 * reads as a bug.
 */
import { callGQL } from "@/api/stash";
import { t } from "@/lib/i18n";
import { appUrl } from "@/lib/url";
import { React } from "@/ui/react";
import { pageActions } from "../context";
import { resolveBase } from "../data/datasets";
import { SceneGrid, type SceneItem } from "../render/scene-cards";
import { dpPrefs, notifyItems, pageState as state, toNum } from "../state";
import {
  FOLLOW_KEY,
  type FollowEntry,
  followList,
  followStore,
  followToggle,
} from "../stores";
import {
  faChevronDown,
  faHeart,
  faHeartCircleMinus,
  Icon,
} from "@/native/stash";
import { defaultPerformerImage } from "@/lib/default-performer-image";
import { itemHaystack } from "../ui/dom";
import { errText, StateBox } from "../ui/status";

interface FollowItem {
  endpoint: string;
  scene: {
    id: string | number;
    release_date?: string | null;
    title?: string | null;
    code?: string | null;
    details?: string | null;
    studio?: { name?: string | null } | null;
    performers?: Array<{
      performer?: { name?: string | null } | null;
    } | null> | null;
    tags?: Array<{ name?: string | null } | null> | null;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

interface FollowGroup {
  performer: { stashId: string; name?: string; image?: string };
  items: FollowItem[];
}

/** Matches a group against the search box: the name, or any of its scenes. */
function matchesQuery(query: string, entry: FollowEntry, group?: FollowGroup) {
  if (
    String(entry.name || "")
      .toLowerCase()
      .includes(query)
  )
    return true;
  return !!group?.items.some((item) => itemHaystack(item).includes(query));
}

/**
 * The import Favorites action: library favourites linked to this source.
 *
 * It reports its own progress: busy, then "imported N" / "already followed" /
 * "failed", and returns to idle after a moment.
 */
export function ImportButton(): unknown {
  const [face, setFace] = React.useState<"ok" | "err" | "busy" | null>(null);
  const [label, setLabel] = React.useState(() => t("dp.follow.import"));
  const [title, setTitle] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined
  );

  React.useEffect(() => {
    return () => {
      clearTimeout(timer.current);
    };
  }, []);

  const idle = () => {
    setFace(null);
    setLabel(t("dp.follow.import"));
    setTitle("");
  };
  const later = (delay: number, after: () => void) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(after, delay);
  };

  const run = () => {
    if (busy) return;
    setBusy(true);
    setFace("busy");
    setLabel(t("dp.follow.importing"));
    importFavorites()
      .then((result) => {
        setBusy(false);
        if (result.imported > 0) {
          setFace("ok");
          setLabel(t("dp.follow.imported", { n: result.imported }));
          later(1400, () => {
            idle();
            pageActions().render();
          });
          return;
        }
        setFace("ok");
        setLabel(t("dp.follow.already"));
        setTitle(t("dp.follow.alreadyTitle"));
        later(2000, idle);
      })
      .catch(() => {
        setBusy(false);
        setFace("err");
        setLabel(t("dp.follow.importFailed"));
        later(2200, idle);
      });
  };

  return (
    <button
      type="button"
      className={`btn ${
        face === "ok"
          ? "btn-success"
          : face === "err"
            ? "btn-danger"
            : "btn-outline-secondary"
      }`}
      title={title}
      disabled={busy}
      onClick={run}
    >
      <Icon icon={faHeart} />
      <span>{label}</span>
    </button>
  );
}

function FollowRow(props: {
  entry: FollowEntry;
  group: FollowGroup | undefined;
  query: string;
}): unknown {
  const entry = props.entry;
  const group = props.group;
  const stashId = String(entry.stashId);
  const isOpen = !!group && state.followOpenKey === stashId;
  const toggle = () => {
    if (!group) return;
    state.followOpenKey = isOpen ? null : stashId;
    pageActions().render();
  };

  const previewOnly = !!(group?.items.length && !notifyItems(group).length);
  const sub = !group?.items.length
    ? t("dp.follow.noNew")
    : previewOnly
      ? t("dp.follow.previewOnly", { n: group.items.length })
      : t("dp.follow.newCount", { n: group.items.length });

  return (
    <div className="sdr-dp-fgrp" data-stash-id={stashId}>
      <div
        className={`sdr-dp-fgrp-head${group ? " is-toggle" : ""}`}
        onClick={group ? toggle : undefined}
      >
        <img
          loading="lazy"
          alt={entry.name || ""}
          src={entry.image || group?.performer.image || defaultPerformerImage()}
          onError={(event: Event) => {
            (event.currentTarget as HTMLImageElement).src =
              defaultPerformerImage();
          }}
        />
        <div className="sdr-dp-fgrp-info">
          <div className="sdr-dp-mini-name">
            {entry.name || t("dp.overview.unknown")}
          </div>
          <div className="sdr-dp-mini-sub">{sub}</div>
        </div>
        <div className="sdr-dp-fgrp-acts">
          {/* A chevron glyph is too thin at 13px and renders differently per
              platform, so the arrow is an SVG and its rotation is the
              transition. */}
          {group ? (
            <button
              type="button"
              className={`sdr-dp-fgrp-caret${isOpen ? " open" : ""}`}
              title={t("dp.follow.expand")}
              onClick={(event: Event) => {
                event.stopPropagation();
                toggle();
              }}
            >
              <Icon icon={faChevronDown} />
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-outline-secondary btn-sm"
            onClick={(event: Event) => {
              event.stopPropagation();
              if (group) pageActions().openPerfFilter(group);
              else if (entry.localId) {
                window.location.assign(appUrl(`/performers/${entry.localId}`));
              }
            }}
          >
            {t("dp.follow.details")}
          </button>
          {/* Unfollow is a red tonal icon-only button: the old heart read as
              "favourite", and adding the word made the English button twice as
              wide as the Chinese. */}
          <button
            type="button"
            className="btn btn-outline-danger btn-sm"
            title={t("dp.follow.unfollow")}
            aria-label={t("dp.follow.unfollow")}
            onClick={(event: Event) => {
              event.stopPropagation();
              followToggle(entry);
              pageActions().render();
            }}
          >
            <Icon icon={faHeartCircleMinus} />
          </button>
        </div>
      </div>
      {group && isOpen ? (
        <div className="sdr-dp-fgrp-body">
          {/* The group's own pager would duplicate the page number with the
              view's, so the body shows the first page's worth and "Details"
              opens the full list. */}
          <SceneGrid
            items={
              (props.query
                ? group.items.filter((item) =>
                    itemHaystack(item).includes(props.query)
                  )
                : group.items
              ).slice(0, toNum(dpPrefs().perPage, 24)) as unknown as SceneItem[]
            }
            options={{}}
          />
        </div>
      ) : null}
    </div>
  );
}

export function FollowView(): unknown {
  const latest = state.d.latest as
    | {
        source: { endpoint: string };
        actorsWithNew?: FollowGroup[];
      }
    | undefined;
  const allFollow = followList();
  if (!latest) {
    return state.err.latest ? (
      <StateBox
        kind="error"
        message={errText(state.err.latest)}
        retry={() => pageActions().ensureData(["latest"])}
      />
    ) : (
      <StateBox kind="loading" />
    );
  }

  // One source at a time: a performer linked to another source is not shown as
  // "no new releases here" — switching the source brings them back.
  const sourceEndpoint = String(latest.source.endpoint).toLowerCase();
  let followed = allFollow.filter(
    (entry) => String(entry.endpoint || "").toLowerCase() === sourceEndpoint
  );

  // Following a performer and then ignoring them must not silence the row.
  const ignoredPerformers = pageActions().ignoredPerformers();
  const ignored: FollowEntry[] = [];
  if (Object.keys(ignoredPerformers).length) {
    const prefix = `${sourceEndpoint}:`;
    followed = followed.filter((entry) => {
      if (ignoredPerformers[prefix + String(entry.stashId).toLowerCase()]) {
        ignored.push(entry);
        return false;
      }
      return true;
    });
  }

  const groups = latest.actorsWithNew || [];
  const byStash: Record<string, FollowGroup | undefined> = {};
  for (const group of groups) byStash[String(group.performer.stashId)] = group;

  // No followed performer for this source at all is a different answer from
  // "the search matched nothing", so the two are decided in that order.
  let emptyKind: "none" | "search" | null = null;
  if (!followed.length) {
    emptyKind = "none";
  } else {
    // The search box filters by performer name, or by any scene in the group.
    const query = state.search.trim().toLowerCase();
    if (query) {
      followed = followed.filter((entry) =>
        matchesQuery(query, entry, byStash[String(entry.stashId)])
      );
      if (!followed.length) emptyKind = "search";
    }
  }
  const query = state.search.trim().toLowerCase();

  /** Performers with something new first; by name within a tier. */
  function tier(group: FollowGroup | undefined): number {
    if (!group) return 1;
    return notifyItems(group).length ? 0 : 1;
  }
  if (!emptyKind) {
    followed = followed.slice().sort((a, b) => {
      const tierA = tier(byStash[String(a.stashId)]);
      const tierB = tier(byStash[String(b.stashId)]);
      if (tierA !== tierB) return tierA - tierB;
      return String(a.name || "").localeCompare(String(b.name || ""), "ja", {
        numeric: true,
      });
    });
  }

  return (
    <>
      {ignored.length ? (
        <div className="sdr-dp-ignbar">
          <span className="sdr-dp-ignbar-text">
            {t(
              ignored.length > 1
                ? "dp.follow.ignoredMany"
                : "dp.follow.ignoredOne",
              { n: ignored.length }
            )}
          </span>
          <button
            type="button"
            className="btn btn-outline-secondary btn-sm"
            onClick={() => pageActions().switchView("ignored")}
          >
            {t("dp.follow.manage")}
          </button>
        </div>
      ) : null}

      {emptyKind === "search" ? (
        <StateBox kind="empty" message={t("dp.follow.emptySearch")} />
      ) : emptyKind === "none" ? (
        <StateBox
          kind="empty"
          message={
            ignored.length
              ? t("dp.follow.emptyAllIgnored")
              : allFollow.length
                ? t("dp.follow.emptyOtherSource")
                : t("dp.follow.emptyNone")
          }
        >
          <ImportButton />
        </StateBox>
      ) : (
        <>
          <div className="sdr-dp-followbar">
            <span className="sdr-dp-pcount">
              {t("dp.follow.counts", { followed: followed.length })}
            </span>
            <div className="sdr-dp-followbar-acts">
              <ImportButton />
            </div>
          </div>
          {followed.map((entry) => (
            <FollowRow
              key={String(entry.stashId)}
              entry={entry}
              group={byStash[String(entry.stashId)]}
              query={query}
            />
          ))}
        </>
      )}
    </>
  );
}

/** Mounts the follow view into `container` (the content area, or a test). */

/** The import Favorites action: library favourites linked to this source. */
export function importFavorites(): Promise<{
  imported: number;
  skipped: number;
  noId: number;
}> {
  return resolveBase().then((base) => {
    const sourceEndpoint = String(base.source.endpoint).toLowerCase();
    return callGQL<{
      findPerformers?: {
        performers?: Array<{
          id: unknown;
          name?: string;
          image_path?: string | null;
          stash_ids?: Array<{ endpoint?: string; stash_id?: string }>;
        }>;
      };
    }>(
      "query{findPerformers(performer_filter:{filter_favorites:true},filter:{per_page:-1}){performers{id name image_path stash_ids{endpoint stash_id}}}}"
    ).then((data) => {
      const performers = data?.findPerformers?.performers || [];
      const store = followStore();
      let imported = 0;
      let skipped = 0;
      let noId = 0;
      const added: FollowEntry[] = [];
      for (const performer of performers) {
        const links = performer.stash_ids || [];
        const hit = links.find(
          (link) =>
            link.stash_id &&
            String(link.endpoint).toLowerCase() === sourceEndpoint
        );
        if (!hit?.stash_id) {
          noId++;
          continue;
        }
        const stashId = String(hit.stash_id);
        if (store.performers[stashId]) {
          skipped++;
          continue;
        }
        store.performers[stashId] = {
          stashId,
          endpoint: hit.endpoint,
          name: performer.name || "",
          image: performer.image_path || null,
          localId: String(performer.id),
          addedAt: Date.now(),
        };
        added.push(store.performers[stashId] as FollowEntry);
        imported++;
      }
      try {
        localStorage.setItem(FOLLOW_KEY, JSON.stringify(store));
      } catch {
        /* the server mirror below still carries it */
      }
      // The store write is already mirrored per entry elsewhere; this path
      // mirrors the batch directly.
      for (const entry of added) {
        try {
          (
            window as Window & {
              SDR?: { store?: { followSet?(entry: FollowEntry): void } };
            }
          ).SDR?.store?.followSet?.(entry);
        } catch {
          /* localStorage is the fallback */
        }
      }
      return { imported, skipped, noId };
    });
  });
}
