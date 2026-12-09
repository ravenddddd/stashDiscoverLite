/**
 * The row under a scene card's cover: the tag and performer counts, and the
 * marks (owned, ranking, unreleased, wanted or ignored).
 *
 * The counts open a native `HoverPopover`; the chips inside are drawn by
 * `ui/cards/performer-tag-row`, the same row the co-star card uses. A source's
 * ids are resolved against the library first, so a record renamed in Stash
 * reads the way the reader named it, and two box tags the library merged into
 * one record are shown once.
 */
import { lookupPerformers, type LocalPerformer } from "@/data/performer-links";
import { lookupTags, type LocalTag } from "@/data/tag-links";
import { t } from "@/lib/i18n";
import { appUrl, discoverPerformerPath, discoverTagPath } from "@/lib/url";
import { HoverPopover } from "@/native/components/Shared/HoverPopover";
import {
  Badge,
  Button,
  ButtonGroup,
  faBox,
  faCalendarDays,
  faCloud,
  faEyeSlash,
  faFire,
  faRss,
  faStar,
  faTags,
  faUser,
  Icon,
} from "@/native/stash";
import { PerformerTagRow } from "./performer-tag-row";
import { React } from "../react";
import type { SceneCardView } from "./scene-card-view";
import { Tip } from "@/ui/tip";

/**
 * One of the card's marks: a quiet square beside the counts, with a Tip the
 * way every icon-only control draws one.
 *
 * The wrapper matters: a bare Button here would be a direct `.btn` child of
 * the popovers' ButtonGroup, and Bootstrap's `.btn-group > .btn { flex: 1 1
 * auto }` would stretch it across the row and fling the glyph to the far edge.
 */
function CardMark(props: {
  label: string;
  icon: unknown;
  /** An extra positioning class (`sdl-card-trend`). */
  className?: string;
}): unknown {
  return (
    <div
      className={
        "sdl-card-decision" + (props.className ? ` ${props.className}` : "")
      }
    >
      <Tip label={props.label} placement="bottom">
        <Button className="minimal" aria-label={props.label}>
          <Icon icon={props.icon} />
        </Button>
      </Tip>
    </div>
  );
}

export function CardPopovers(props: {
  view: SceneCardView;
  endpoint: string;
  /** "Preview", the mark on an unreleased scene's cover. */
  upcoming?: string | null;
}): unknown {
  const view = props.view;
  const endpoint = props.endpoint;
  const performerKey = view.performers
    .map((performer) => performer.id)
    .join(",");
  const tagKey = view.tags.map((tag) => tag.id).join(",");
  const [localPerformers, setLocalPerformers] = React.useState<
    Map<string, LocalPerformer>
  >(new Map());
  const [localTags, setLocalTags] = React.useState<Map<string, LocalTag>>(
    new Map()
  );

  React.useEffect(() => {
    const ids = view.performers
      .map((performer) => performer.id)
      .filter(Boolean);
    if (!endpoint || !ids.length) return;
    let live = true;
    lookupPerformers(endpoint, ids).then((byId) => {
      if (live) setLocalPerformers(byId);
    });
    return () => {
      live = false;
    };
  }, [endpoint, performerKey]);

  React.useEffect(() => {
    const ids = view.tags.map((tag) => tag.id).filter(Boolean);
    if (!endpoint || !ids.length) return;
    let live = true;
    lookupTags(endpoint, ids).then((byId) => {
      if (live) setLocalTags(byId);
    });
    return () => {
      live = false;
    };
  }, [endpoint, tagKey]);

  // An unreleased scene keeps its calendar mark even when it has no tags or
  // performers to put in the row; a ranked scene keeps its flame the same way.
  if (
    !view.tags.length &&
    !view.performers.length &&
    !props.upcoming &&
    !view.trendRank &&
    !view.owned &&
    !view.decision
  ) {
    return null;
  }

  // One chip per local record. A scene can carry two box tags the library
  // merged into one tag; the chips would otherwise repeat the same name.
  // Cloud-only tags have no local id, so their box id is the identity.
  const seenTags = new Set<string>();
  const tags = view.tags
    .filter((tag) => {
      const local = localTags.get(tag.id);
      const key = local?.id ? `local:${local.id}` : `box:${tag.id || tag.name}`;
      if (seenTags.has(key)) return false;
      seenTags.add(key);
      return true;
    })
    .map((tag) => {
      const local = localTags.get(tag.id);
      // Always the plugin's own page; the box id is what it is keyed by.
      const href =
        tag.id && endpoint ? appUrl(discoverTagPath(tag.id, endpoint)) : "";
      return {
        key: tag.id || tag.name,
        name: local?.name || tag.name,
        href,
        local: Boolean(local),
        state: local?.state ?? null,
      };
    });

  const seenPerformers = new Set<string>();
  const performers = [...view.performers]
    .filter((performer) => {
      const local = localPerformers.get(performer.id);
      const key = local?.id
        ? `local:${local.id}`
        : `box:${performer.id || performer.name}`;
      if (seenPerformers.has(key)) return false;
      seenPerformers.add(key);
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((performer) => {
      const local = localPerformers.get(performer.id);
      // In the library: its own page. On a source only: the plugin's
      // performer page, not the box's website.
      const path =
        performer.id && endpoint
          ? discoverPerformerPath(performer.id, endpoint)
          : "";
      // The plugin's own page for both: a performer in the library keeps its
      // own page one pill away there.
      const href = path ? appUrl(path) : "";
      return {
        key: performer.id || performer.name,
        name: local?.name || performer.name,
        image: local?.image_path || performer.image,
        href,
        path,
        local: Boolean(local),
        state: local?.state ?? null,
      };
    });

  const ownedLabel = t("sdl.filter.library.owned");
  const trendLabel = view.trendRank
    ? t("sdl.scenes.card.popover.trendRank", {
        rank: view.trendRank,
        total: view.trendTotal ?? 0,
      })
    : "";
  const decisionLabel = view.decision
    ? t(
        view.decision === "ignored"
          ? "sdl.decision.ignored"
          : "sdl.decision.wanted"
      )
    : "";

  return (
    <>
      <hr />
      <ButtonGroup className="card-popovers">
        {tags.length ? (
          <HoverPopover
            className="tag-count"
            placement="bottom"
            content={
              <div className="sdl-pill-row">
                {tags.map((tag) => (
                  <Badge
                    key={tag.key}
                    className="tag-item tag-link"
                    variant="secondary"
                  >
                    {tag.href ? (
                      <a
                        className="sdl-tag-source-link"
                        href={tag.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={
                          tag.local
                            ? tag.state
                              ? t(
                                  tag.state === "subscribed"
                                    ? "sdl.subscription.subscribed"
                                    : "sdl.subscription.ignored"
                                )
                              : undefined
                            : t("sdl.general.notInLibrary")
                        }
                      >
                        {tag.local ? null : (
                          <Icon
                            className="sdl-tag-source-icon"
                            icon={faCloud}
                          />
                        )}
                        {tag.state ? (
                          <Icon
                            className="sdl-tag-source-icon"
                            icon={
                              tag.state === "subscribed" ? faRss : faEyeSlash
                            }
                          />
                        ) : null}
                        {tag.name}
                      </a>
                    ) : (
                      <span>{tag.name}</span>
                    )}
                  </Badge>
                ))}
              </div>
            }
          >
            <Button className="minimal">
              <Icon icon={faTags} />
              <span>{tags.length}</span>
            </Button>
          </HoverPopover>
        ) : null}
        {performers.length ? (
          <HoverPopover
            className="performer-count"
            placement="bottom"
            content={
              <div>
                {performers.map((performer) => (
                  <PerformerTagRow key={performer.key} performer={performer} />
                ))}
              </div>
            }
          >
            <Button className="minimal">
              <Icon icon={faUser} />
              <span>{performers.length}</span>
            </Button>
          </HoverPopover>
        ) : null}
        {view.owned ? <CardMark label={ownedLabel} icon={faBox} /> : null}
        {view.trendRank ? (
          <CardMark
            label={trendLabel}
            icon={faFire}
            className="sdl-card-trend"
          />
        ) : null}
        {props.upcoming ? (
          <CardMark label={props.upcoming} icon={faCalendarDays} />
        ) : null}
        {view.decision ? (
          <CardMark
            label={decisionLabel}
            icon={view.decision === "ignored" ? faEyeSlash : faStar}
          />
        ) : null}
      </ButtonGroup>
    </>
  );
}
