// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * One performer in a card's hover popover: the portrait and the name.
 *
 * Stash's scene card draws this row (`performer-tag-container`) with the
 * portrait as a link to the performer's page and the name as its `tag-item`
 * chip; a source-only performer also wears the cloud that says the reader is
 * about to leave the library. The Discover page's co-star card draws the same
 * fact about a different set of people, so the row is written once here and
 * both popovers use it — the two cannot drift into looking different.
 */
import { t } from "@/lib/i18n";
import { localImage } from "@/lib/image-cache";
import type { EntityState } from "@/data/state-field";
import { Badge, faCloud, faEyeSlash, faRss, Icon } from "@/native/stash";
import { React } from "./react";
import { appUrl } from "@/lib/url";

export interface TagRowPerformer {
  /** Stable key: the source id, or the name when there is none. */
  key: string;
  name: string;
  image?: string | null;
  /** The plugin's page for the performer; empty when there is none. */
  href?: string | null;
  /** In the library: no cloud, and no "not in library" title. */
  local?: boolean;
  /** The reader's state on the local record, when it has one. */
  state?: EntityState | null;
}

export function PerformerTagRow(props: {
  performer: TagRowPerformer;
}): unknown {
  const performer = props.performer;
  const href = performer.href ? appUrl(performer.href) : "";
  // The chip explains its own mark: outside the library, or the state the
  // plugin keeps on the local record.
  const title =
    performer.local === false
      ? t("sdl.general.notInLibrary")
      : performer.state
        ? t(
            performer.state === "subscribed"
              ? "sdl.subscription.subscribed"
              : "sdl.subscription.ignored"
          )
        : undefined;
  const image = performer.image ? (
    <img
      className="image-thumbnail"
      alt={performer.name}
      src={localImage(performer.image) || performer.image}
    />
  ) : null;

  return (
    <div className="performer-tag-container row">
      {image ? (
        href ? (
          <a
            className="performer-tag col m-auto zoom-2"
            href={href}
            target="_blank"
            rel="noopener noreferrer"
          >
            {image}
          </a>
        ) : (
          <span className="performer-tag col m-auto zoom-2">{image}</span>
        )
      ) : null}
      {href ? (
        <Badge className="tag-item tag-link d-block" variant="secondary">
          <a
            className="sdl-tag-source-link"
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            title={title}
          >
            {performer.local === false ? (
              <Icon className="sdl-tag-source-icon" icon={faCloud} />
            ) : null}
            {performer.state ? (
              <Icon
                className="sdl-tag-source-icon"
                icon={performer.state === "subscribed" ? faRss : faEyeSlash}
              />
            ) : null}
            {performer.name}
          </a>
        </Badge>
      ) : (
        <Badge className="tag-item tag-link d-block" variant="secondary">
          {performer.name}
        </Badge>
      )}
    </div>
  );
}
