// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The tag detail page, copied from Stash.
 *
 * Upstream: https://github.com/stashapp/stash
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE)
 *
 * Sources:
 *   ui/v2.5/src/components/Tags/TagDetails/Tag.tsx
 *   ui/v2.5/src/components/Tags/TagDetails/TagDetailsPanel.tsx
 *   ui/v2.5/src/index.scss (#tag-page, .detail-header, ...)
 *
 * Adaptations: the edit/favorite/merging halves are not copied (the plugin
 * never writes Stash's entities). A stash-box tag has no parents or children —
 * those rows appear for a tag that is in the library, linking to Stash's own
 * tag pages.
 */
import { defaultEntityImage } from "@/lib/default-image";
import { localImage } from "@/lib/image-cache";
import { discoverTagPath } from "@/lib/url";
import {
  AliasList,
  DetailImage,
  DetailItem,
  DetailTitle,
  ExpandCollapseButton,
  HeaderImage,
  SourceCloud,
  type StashID,
} from "./details";
import { FormattedMessage, React, RouterLink, Spinner, useIntl } from "./stash";
import { StashIdPill } from "./StashIdPill";

export interface TagProfile {
  name?: string;
  /** The local tag's logo; a stash-box tag has none. */
  image?: string;
  description?: string | null;
  aliases?: string[];
  parents?: Array<{ id?: string; name?: string; boxId?: string }>;
  children?: Array<{ id?: string; name?: string; boxId?: string }>;
  stashIds?: StashID[];
}

/** `renderStashIDs` from `TagDetailsPanel.tsx`. */
function stashIdList(ids: StashID[] | undefined): unknown {
  if (!ids?.length) return null;
  return (
    <ul className="pl-0">
      {ids.map((id) => (
        <li key={id.stash_id} className="row no-gutters">
          <StashIdPill
            endpoint={id.endpoint}
            endpointName={id.name || id.endpoint}
            stashId={id.stash_id}
            linkType="tags"
          />
        </li>
      ))}
    </ul>
  );
}

/** One related tag, as Stash's `TagLink` draws it in the details panel. */
function TagLinks(props: {
  tags?: Array<{ id?: string; name?: string; boxId?: string }>;
  endpoint?: string;
}): unknown {
  const tags = (props.tags ?? []).filter((tag) => tag?.name);
  if (!tags.length) return null;
  return (
    <ul className="pl-0">
      {tags.map((tag) => (
        <li key={tag.id || tag.name}>
          {tag.boxId ? (
            <RouterLink to={discoverTagPath(tag.boxId, props.endpoint)}>
              {tag.name}
            </RouterLink>
          ) : tag.id ? (
            <RouterLink to={`/tags/${encodeURIComponent(tag.id)}`}>
              {tag.name}
            </RouterLink>
          ) : (
            tag.name
          )}
        </li>
      ))}
    </ul>
  );
}

/** `TagDetailsPanel`, with the fields a tag page has. */
function TagDetailsPanel(props: {
  profile: TagProfile;
  endpoint?: string;
  fullWidth?: boolean;
}): unknown {
  const profile = props.profile;
  // `DetailItem` skips an empty value, so a row is only handed an element
  // when it has something to draw — as Stash's `renderParentsField` does.
  const parents = (profile.parents ?? []).filter((tag) => tag?.name);
  const children = (profile.children ?? []).filter((tag) => tag?.name);
  return (
    <div className="detail-group">
      <DetailItem
        id="description"
        value={profile.description}
        fullWidth={props.fullWidth}
      />
      <DetailItem
        id="parent_tags"
        value={
          parents.length ? (
            <TagLinks tags={parents} endpoint={props.endpoint} />
          ) : undefined
        }
        fullWidth={props.fullWidth}
      />
      <DetailItem
        id="sub_tags"
        value={
          children.length ? (
            <TagLinks tags={children} endpoint={props.endpoint} />
          ) : undefined
        }
        fullWidth={props.fullWidth}
      />
      <DetailItem
        id="stash_ids"
        value={stashIdList(profile.stashIds)}
        fullWidth={props.fullWidth}
      />
    </div>
  );
}

/**
 * `TagPage` from `TagDetails/Tag.tsx`: the header, then the tabs area. The
 * sticky compressed header and the editing half are not copied.
 */
export function TagPage(props: {
  profile: TagProfile;
  /** The record is still on its way. */
  loading?: boolean;
  /** The source the tag belongs to, for the related-tag links. */
  endpoint?: string;
  /** Only on the source: the name carries the cloud marker. */
  sourceOnly?: boolean;
  /** The tab area: the scene list. */
  children?: unknown;
  /** Drawn beside the title, after the collapse button: the state buttons. */
  titleExtra?: unknown;
  /** Drawn under the details, in Stash's `details-edit` row: the page's actions. */
  detailsActions?: unknown;
}): unknown {
  const profile = props.profile;
  const [collapsed, setCollapsed] = React.useState(false);
  const intl = useIntl();
  const nativeLoading = intl.formatMessage({ id: "loading.generic" });
  const loadingText =
    nativeLoading === "loading.generic" ? "Loading…" : nativeLoading;
  const source = String(profile.image ?? "");
  // The cached copy first, as the performer and studio pages do; native's
  // default tag glyph when the tag has no picture at all.
  const image =
    (source ? localImage(source) : undefined) ||
    source ||
    defaultEntityImage("tag");

  return (
    <div id="tag-page" className="row">
      <div
        className={
          collapsed ? "detail-header collapsed" : "detail-header full-width"
        }
      >
        <div className="detail-container">
          {props.loading ? (
            <div className="LoadingIndicator sdl-dp-state">
              <Spinner animation="border" role="status">
                <span className="sr-only">{loadingText}</span>
              </Spinner>
              <h4 className="LoadingIndicator-message">{loadingText}</h4>
            </div>
          ) : (
            <>
              <HeaderImage>
                <DetailImage
                  className="logo"
                  src={image}
                  alt={profile.name ?? ""}
                />
              </HeaderImage>
              <div className="row">
                <div className="tag-head col">
                  <DetailTitle
                    name={profile.name ?? ""}
                    classNamePrefix="tag"
                    pretitle={props.sourceOnly ? <SourceCloud /> : null}
                  >
                    <ExpandCollapseButton
                      collapsed={collapsed}
                      setCollapsed={setCollapsed}
                    />
                    {props.titleExtra}
                  </DetailTitle>
                  <AliasList aliases={profile.aliases} />
                  <TagDetailsPanel
                    profile={profile}
                    endpoint={props.endpoint}
                    fullWidth={!collapsed}
                  />
                  {props.detailsActions ? (
                    <div className="details-edit mb-2 sdl-detail-actions">
                      {props.detailsActions}
                    </div>
                  ) : null}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
      <div className="detail-body">
        <div className="tag-body">
          <div className="tag-tabs">{props.children}</div>
        </div>
      </div>
    </div>
  );
}
