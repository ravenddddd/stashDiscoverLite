// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The studio detail page, copied from Stash.
 *
 * Upstream: https://github.com/stashapp/stash
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE)
 *
 * Sources:
 *   ui/v2.5/src/components/Studios/StudioDetails/Studio.tsx
 *   ui/v2.5/src/components/Studios/StudioDetails/StudioDetailsPanel.tsx
 *   ui/v2.5/src/index.scss (.detail-header, .detail-group, #studio-page, ...)
 *
 * Adaptations: the edit/favorite/rating/o-counter/background-image halves are
 * not copied (the plugin never writes Stash's entities); the profile arrives
 * as plain fields; the source links are the stash-id pills the performer page
 * already uses, and the parent studio opens this plugin's own studio page.
 */
import { appUrl, discoverStudioPath } from "@/lib/url";
import { localImage } from "@/lib/image-cache";
import {
  AliasList,
  DetailItem,
  DetailTitle,
  ExpandCollapseButton,
  HeaderImage,
  type StashID,
} from "./details";
import {
  Badge,
  FormattedMessage,
  React,
  RouterLink,
  Spinner,
  useIntl,
} from "./stash";
import { StashIdPill } from "./StashIdPill";

export interface StudioProfile {
  name?: string;
  image?: string;
  aliases?: string[];
  details?: string | null;
  urls?: string[];
  /** The parent studio on the source, when it has one. */
  parent?: { id?: string; name?: string } | null;
  /** The local studio's tags; a source-only studio has none. */
  tags?: Array<{ id?: string; name?: string }>;
  stashIds?: StashID[];
}

/** `renderStashIDs` from `StudioDetailsPanel.tsx`. */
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
            linkType="studios"
          />
        </li>
      ))}
    </ul>
  );
}

/** `StudioDetailsPanel`, with the fields a studio page has. */
function StudioDetailsPanel(props: {
  profile: StudioProfile;
  endpoint?: string;
  fullWidth?: boolean;
}): unknown {
  const profile = props.profile;
  const urls = (profile.urls ?? []).filter(Boolean);
  const tags = (profile.tags ?? []).filter((tag) => tag?.name);

  return (
    <div className="detail-group">
      <DetailItem
        id="details"
        value={profile.details}
        fullWidth={props.fullWidth}
      />
      {urls.length ? (
        <DetailItem
          id="urls"
          fullWidth={props.fullWidth}
          value={
            <ul className="pl-0">
              {urls.map((url) => (
                <li key={url}>
                  <a href={url} target="_blank" rel="noreferrer">
                    {url}
                  </a>
                </li>
              ))}
            </ul>
          }
        />
      ) : null}
      <DetailItem
        id="parent_studios"
        fullWidth={props.fullWidth}
        value={
          profile.parent?.name && profile.parent.id ? (
            <RouterLink
              to={discoverStudioPath(profile.parent.id, props.endpoint)}
            >
              {profile.parent.name}
            </RouterLink>
          ) : (
            ""
          )
        }
      />
      {tags.length ? (
        <DetailItem
          id="tags"
          fullWidth={props.fullWidth}
          value={
            <ul className="pl-0">
              {tags.map((tag) => (
                <li key={tag.id || tag.name}>
                  <Badge variant="secondary" className="tag-item tag-link">
                    <a href={appUrl(`/tags/${String(tag.id ?? "")}`)}>
                      {tag.name}
                    </a>
                  </Badge>
                </li>
              ))}
            </ul>
          }
        />
      ) : null}
      <DetailItem
        id="stash_ids"
        value={stashIdList(profile.stashIds)}
        fullWidth={props.fullWidth}
      />
    </div>
  );
}

/**
 * `StudioPage` from `StudioDetails/Studio.tsx`: the header, then the tabs
 * area. The sticky compressed header and the editing half are not copied.
 */
export function StudioPage(props: {
  profile: StudioProfile;
  /** The rest of the profile is still on its way. */
  loading?: boolean;
  /** The source the studio belongs to, for the parent link. */
  endpoint?: string;
  /** The tab area: the scene list. */
  children?: unknown;
}): unknown {
  const profile = props.profile;
  const [collapsed, setCollapsed] = React.useState(false);
  const intl = useIntl();
  const nativeLoading = intl.formatMessage({ id: "loading.generic" });
  const loadingText =
    nativeLoading === "loading.generic" ? "Loading…" : nativeLoading;
  const source = String(profile.image ?? "");
  const image = localImage(source) ?? source;

  return (
    <div id="studio-page" className="row">
      <div
        className={
          collapsed ? "detail-header collapsed" : "detail-header full-width"
        }
      >
        <div className="detail-container">
          <HeaderImage>
            {image ? (
              <img className="logo" src={image} alt={profile.name ?? ""} />
            ) : null}
          </HeaderImage>
          <div className="row">
            <div className="studio-head col">
              <DetailTitle name={profile.name ?? ""} classNamePrefix="studio">
                <ExpandCollapseButton
                  collapsed={collapsed}
                  setCollapsed={setCollapsed}
                />
              </DetailTitle>
              <AliasList aliases={profile.aliases} />
              <StudioDetailsPanel
                profile={profile}
                endpoint={props.endpoint}
                fullWidth={!collapsed}
              />
              {props.loading ? (
                <div className="LoadingIndicator sdr-dp-state">
                  <Spinner animation="border" role="status">
                    <span className="sr-only">{loadingText}</span>
                  </Spinner>
                  <h4 className="LoadingIndicator-message">{loadingText}</h4>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
      <div className="detail-body">
        <div className="studio-body">
          <div className="studio-tabs">{props.children}</div>
        </div>
      </div>
    </div>
  );
}
