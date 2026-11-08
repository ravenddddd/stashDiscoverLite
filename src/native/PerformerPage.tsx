/**
 * The performer detail page, copied from Stash.
 *
 * Upstream: https://github.com/stashapp/stash
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE)
 *
 * Sources:
 *   ui/v2.5/src/components/Performers/PerformerDetails/Performer.tsx
 *   ui/v2.5/src/components/Performers/PerformerDetails/PerformerDetailsPanel.tsx
 *   ui/v2.5/src/components/Shared/DetailItem.tsx
 *   ui/v2.5/src/components/Shared/DetailsPage/{DetailTitle,AliasList,HeaderImage}.tsx
 *   ui/v2.5/src/components/Shared/CountryFlag.tsx
 *   ui/v2.5/src/index.scss (.detail-header, .detail-group, .detail-item, ...)
 *
 * Adaptations: the edit/merge/favorite/rating/lightbox halves are not copied
 * (the plugin never writes Stash's entities); the profile arrives as plain
 * fields instead of a GraphQL fragment; the country name is the value Stash
 * stores (the plugin has no localised country table); gender labels come from
 * the plugin's own catalog.
 */
import {
  faChevronDown,
  faChevronUp,
  FormattedMessage,
  Icon,
  React,
  useIntl,
} from "./stash";

export interface PerformerDetail {
  name?: string | null;
  image?: string | null;
  gender?: string | null;
  birth_date?: string | null;
  birthdate?: string | null;
  alias_list?: string[] | null;
  aliases?: string[] | null;
  country?: string | null;
  ethnicity?: string | null;
  hair_color?: string | null;
  eye_color?: string | null;
  height_cm?: number | null;
  measurements?: string | null;
  fake_tits?: string | null;
  career_start?: string | null;
  career_end?: string | null;
  tattoos?: string | null;
  piercings?: string | null;
  stash_ids?: Array<{ endpoint?: string; stash_id?: string }> | null;
}

export interface PerformerProfile {
  name?: string;
  image?: string;
  gender?: string | null;
  birthDate?: string | null;
  country?: string | null;
  aliases?: string[];
  ethnicity?: string | null;
  hairColor?: string | null;
  eyeColor?: string | null;
  heightCm?: number | null;
  measurements?: string | null;
  fakeTits?: string | null;
  tattoos?: string | null;
  piercings?: string | null;
  careerStart?: string | null;
  careerEnd?: string | null;
  /** The source links the local performer carries. */
  stashIds?: StashID[];
}

export interface StashID {
  endpoint: string;
  stash_id: string;
  /** The configured source's name, when the caller knows it. */
  name?: string;
}

/** `DetailItem` from `components/Shared/DetailItem.tsx`. */
function DetailItem(props: {
  id?: string | null;
  value?: unknown;
  title?: string;
  fullWidth?: boolean;
}): unknown {
  if (!props.id || (!props.value && props.value !== 0)) return null;
  const id = props.id;
  const sanitised = id.replace(/_/g, "-");
  return (
    <div className={`detail-item ${id}`}>
      <span className={`detail-item-title ${sanitised}`}>
        <FormattedMessage id={id} />
        {props.fullWidth ? ":" : ""}
      </span>
      <span className={`detail-item-value ${sanitised}`} title={props.title}>
        {props.value}
      </span>
    </div>
  );
}

/** `ExpandCollapseButton` from `components/Shared/CollapseButton.tsx`. */
function ExpandCollapseButton(props: {
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
}): unknown {
  return (
    <span className="detail-expand-collapse">
      <button
        type="button"
        className="btn minimal expand-collapse"
        onClick={(e: { stopPropagation(): void }) => {
          props.setCollapsed(!props.collapsed);
          e.stopPropagation();
        }}
      >
        <Icon icon={props.collapsed ? faChevronDown : faChevronUp} fixedWidth />
      </button>
    </span>
  );
}

/** `DetailTitle` from `components/Shared/DetailsPage/DetailTitle.tsx`. */
function DetailTitle(props: {
  name: string;
  classNamePrefix: string;
  children?: unknown;
}): unknown {
  return (
    <h2>
      <span className={`${props.classNamePrefix}-name`}>{props.name}</span>
      {props.children}
    </h2>
  );
}

/** `AliasList` from `components/Shared/DetailsPage/AliasList.tsx`. */
function AliasList(props: { aliases?: string[] }): unknown {
  if (!props.aliases?.length) return null;
  return (
    <div>
      <span className="alias-head">{props.aliases.join(", ")}</span>
    </div>
  );
}

/** `HeaderImage` from `components/Shared/DetailsPage/HeaderImage.tsx`. */
function HeaderImage(props: { children?: unknown }): unknown {
  return <div className="detail-header-image">{props.children}</div>;
}

/** `getCountryByISO` without Stash's table: the platform knows the names. */
function countryName(iso: string): string {
  try {
    return (
      new Intl.DisplayNames(undefined, { type: "region" }).of(
        iso.toUpperCase()
      ) ?? iso
    );
  } catch {
    return iso;
  }
}

/** `CountryFlag` from `components/Shared/CountryFlag.tsx`, with its name. */
function CountryFlag(props: { country: string }): unknown {
  return (
    <>
      <span className="mr-2">{countryName(props.country)}</span>
      <span
        className={`fi fi-${props.country.toLowerCase()}`}
        title={props.country}
      />
    </>
  );
}

/** `TextUtils.age` from `utils/text.ts`. */
function ageOf(birthDate: string | null | undefined): string {
  if (!birthDate) return "";
  const born = new Date(birthDate);
  if (Number.isNaN(born.getTime())) return "";
  const now = new Date();
  let age = now.getFullYear() - born.getFullYear();
  const monthDelta = now.getMonth() - born.getMonth();
  if (monthDelta < 0 || (monthDelta === 0 && now.getDate() < born.getDate())) {
    age--;
  }
  return age >= 0 && age < 130 ? String(age) : "";
}

/** `getStashboxBase` from `utils/stashbox.ts`. */
function stashboxBase(endpoint: string): string {
  return endpoint.match(/(https?:\/\/.*?\/)graphql/)?.[1] ?? endpoint;
}

/** `StashIDPill` from `components/Shared/StashID.tsx`. */
function StashIDPill(props: { stashID: StashID }): unknown {
  const { endpoint, stash_id } = props.stashID;
  const name = props.stashID.name || endpoint;
  return (
    <span className="stash-id-pill" data-endpoint={name}>
      <span>{name}</span>
      <a
        href={`${stashboxBase(endpoint)}performers/${stash_id}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        {stash_id}
      </a>
    </span>
  );
}

/** `renderStashIDs` from `PerformerDetailsPanel.tsx`. */
function stashIdList(ids: StashID[] | undefined): unknown {
  if (!ids?.length) return null;
  return (
    <ul className="pl-0">
      {ids.map((id) => (
        <li key={id.stash_id} className="row no-gutters">
          <StashIDPill stashID={id} />
        </li>
      ))}
    </ul>
  );
}

/** `PerformerDetailsPanel`, with the fields the catalog carries. */
function PerformerDetailsPanel(props: { profile: PerformerProfile }): unknown {
  const profile = props.profile;
  return (
    <div className="detail-group">
      {profile.gender ? (
        <DetailItem
          id="gender"
          value={<FormattedMessage id={`gender_types.${profile.gender}`} />}
        />
      ) : null}
      <DetailItem
        id="age"
        value={ageOf(profile.birthDate)}
        title={profile.birthDate ?? undefined}
      />
      {profile.country ? (
        <DetailItem
          id="country"
          value={<CountryFlag country={profile.country} />}
        />
      ) : null}
      <DetailItem id="ethnicity" value={profile.ethnicity} />
      <DetailItem id="hair_color" value={profile.hairColor} />
      <DetailItem id="eye_color" value={profile.eyeColor} />
      <DetailItem
        id="height"
        value={profile.heightCm ? `${profile.heightCm} cm` : ""}
      />
      <DetailItem id="measurements" value={profile.measurements} />
      <DetailItem id="fake_tits" value={profile.fakeTits} />
      <DetailItem id="tattoos" value={profile.tattoos} />
      <DetailItem id="piercings" value={profile.piercings} />
      <DetailItem
        id="career_length"
        value={
          profile.careerStart || profile.careerEnd
            ? `${profile.careerStart ?? ""} - ${profile.careerEnd ?? ""}`
            : ""
        }
      />
      {/* Last, as `PerformerDetailsPanel.tsx` renders it (after tags). */}
      <DetailItem id="stash_ids" value={stashIdList(profile.stashIds)} />
    </div>
  );
}

/**
 * `PerformerPage` from `PerformerDetails/Performer.tsx`: the header, then the
 * tabs area. Edit mode, merge, favourite and the lightbox are not copied.
 */
export function PerformerPage(props: {
  profile: PerformerProfile;
  /** The rest of the profile is still on its way. */
  loading?: boolean;
  /** The tab area: the scene list. */
  children?: unknown;
}): unknown {
  const profile = props.profile;
  const [collapsed, setCollapsed] = React.useState(false);
  // Stash's own sentence; the plugin catalogs only answer when an older host
  // does not expose react-intl.
  const intl = useIntl();
  const nativeLoading = intl.formatMessage({ id: "loading.generic" });
  const loadingText =
    nativeLoading === "loading.generic" ? "Loading…" : nativeLoading;
  return (
    <div id="performer-page" className="row">
      <div
        className={
          collapsed ? "detail-header collapsed" : "detail-header full-width"
        }
      >
        <div className="detail-container">
          <HeaderImage>
            <img className="performer" src={profile.image} alt={profile.name} />
          </HeaderImage>
          <div className="row">
            <div className="performer-head col">
              <DetailTitle
                name={profile.name ?? ""}
                classNamePrefix="performer"
              >
                <ExpandCollapseButton
                  collapsed={collapsed}
                  setCollapsed={setCollapsed}
                />
              </DetailTitle>
              <AliasList aliases={profile.aliases} />
              <PerformerDetailsPanel profile={profile} />
              {/* The page's own loading panel, in place under the fields. */}
              {props.loading ? (
                <div className="LoadingIndicator sdr-dp-state" role="status">
                  <div className="spinner-border">
                    <span className="sr-only">{loadingText}</span>
                  </div>
                  <h4 className="LoadingIndicator-message">{loadingText}</h4>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
      <div className="detail-body">
        <div className="performer-body">
          <div className="performer-tabs">{props.children}</div>
        </div>
      </div>
    </div>
  );
}
