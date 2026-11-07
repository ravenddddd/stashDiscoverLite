// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * Copied from Stash, ui/v2.5/src/components/Performers/PerformerCard.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * The structure is native: `GridCard` (with the `card` class react-bootstrap
 * adds) > title with the gender icon and `.performer-name` > image > overlays
 * > details > the count row. Stash's own stylesheet ships the matching
 * `.performer-card` rules, so only the adaptations below are plugin-specific.
 *
 * Adaptations:
 *  - `GQL.PerformerDataFragment` → `PerformerCardData`: a stash-box performer,
 *    with no tags, urls, rating, o_counter or local id.
 *  - No router context (see `lib/native-nav` in the tab): the card's link is
 *    `#` and `onOpen` handles the click.
 *  - No Apollo update: the favourite heart marks a followed performer and does
 *    not toggle (there is no local record to write).
 *  - The popover count buttons link to the library's filtered lists; a
 *    source-only performer has no such page, so the row is a plain button.
 *  - Discover extras, all optional: a badge and a sub line, both plain text on
 *    one line under the name (an age line replaces them when neither is set),
 *    and the scene count. The badge's styling is deliberately left for a
 *    later design pass.
 */
import { defaultPerformerImage } from "@/lib/default-performer-image";
import { localImage } from "@/lib/image-cache";
import { t, tn } from "@/lib/i18n";
import { ageAtDate } from "@/lib/performer-text";
import { GridCard } from "./GridCard";
import { PopoverCountButton } from "./PopoverCountButton";
import { performerImagesUrl, performerScenesUrl } from "./nav";
import {
  ButtonGroup,
  Icon,
  React,
  faCloud,
  faHeart,
  faMars,
  faNonBinary,
  faTransgenderAlt,
  faVenus,
} from "./stash";

export interface PerformerCardData {
  id?: string | number;
  name?: string | null;
  gender?: string | null;
  image?: string | null;
  birthDate?: string | null;
  country?: string | null;
}

function genderIcon(gender: string | null | undefined): unknown {
  switch (String(gender ?? "").toUpperCase()) {
    case "MALE":
      return faMars;
    case "FEMALE":
      return faVenus;
    case "NON_BINARY":
      return faNonBinary;
    default:
      return faTransgenderAlt;
  }
}

/**
 * Stash names all six genders in its own catalog, including the transgender
 * split the plugin does not carry; the id is the enum name.
 */
function genderTitle(gender: string): string {
  return tn(`gender_types.${gender}`);
}

/** `GenderIcon` from the same directory, as a local component. */
function PerformerCardGender(props: { gender?: string | null }): unknown {
  const gender = String(props.gender ?? "").toUpperCase();
  if (!gender) return null;
  return (
    <span title={genderTitle(gender)}>
      <Icon
        data-gender={gender}
        className="gender-icon"
        icon={genderIcon(gender)}
      />
    </span>
  );
}

function PerformerCardTitle(props: { name: string }): unknown {
  return (
    <div>
      <span className="performer-name">{props.name}</span>
    </div>
  );
}

function PerformerCardImage(props: { name: string; src: string }): unknown {
  return (
    <img
      loading="lazy"
      className="performer-card-image"
      alt={props.name}
      src={props.src}
    />
  );
}

export function PerformerCard(props: {
  performer: PerformerCardData;
  /** The scene's date, for the "age at production" line. */
  ageFromDate?: string;
  /** True when the performer only exists on the source, with no local page. */
  showSourceBadge?: boolean;
  /** Opens the performer locally or on the source. */
  onOpen(): void;
  /** A short label for the line under the name (new releases, co-star, rank). */
  badge?: string | null;
  /** The line under the name; the age line when absent. */
  sub?: unknown;
  /** A static heart for a followed performer. */
  followed?: boolean;
  /** The performer's scene and image counts, shown in the native count row. */
  sceneCount?: number;
  imageCount?: number;
  /** The local performer id, for the count row's filtered links. */
  localId?: string | null;
}): unknown {
  const performer = props.performer;
  const name = performer.name ?? "";
  const gender = String(performer.gender ?? "").toUpperCase();
  const image = performer.image ?? "";
  const imageSrc = localImage(image) || image || defaultPerformerImage();
  const country = String(performer.country ?? "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 2);
  const age = ageAtDate(performer.birthDate, props.ageFromDate);

  const open = () => props.onOpen();

  return (
    <div
      className="sdr-performer-tile"
      onClick={(event: { stopPropagation(): void }) => {
        event.stopPropagation();
        open();
      }}
    >
      {props.showSourceBadge ? (
        <span
          className="sdr-performer-source-badge"
          title={t("detail.notInLibrary")}
          aria-label={t("detail.notInLibrary")}
        >
          <Icon icon={faCloud} />
        </span>
      ) : null}
      <GridCard
        className="performer-card card"
        url="#"
        title={<PerformerCardTitle name={name} />}
        pretitleIcon={<PerformerCardGender gender={gender} />}
        image={<PerformerCardImage name={name} src={imageSrc} />}
        overlays={
          <>
            {props.followed ? (
              <button
                type="button"
                className="btn minimal mousetrap favorite-button hide-not-favorite favorite"
                onClick={(event: Event) => event.stopPropagation()}
              >
                <Icon icon={faHeart} size="2x" />
              </button>
            ) : null}
            {country ? (
              <span className="sdr-performer-country">
                <span
                  className={`performer-card__country-flag fi fi-${country.toLowerCase()}`}
                />
                <span className="performer-card__country-string">
                  {country}
                </span>
              </span>
            ) : null}
          </>
        }
        details={
          props.badge || props.sub ? (
            <div className="sdr-performer-sub">
              {props.badge ? <span>{props.badge}</span> : null}
              {props.badge && props.sub ? " · " : null}
              {props.sub}
            </div>
          ) : age ? (
            <div className="performer-card__age">
              {tn("age_on_date", { age })}
            </div>
          ) : null
        }
        popovers={
          props.sceneCount || props.imageCount ? (
            <>
              <hr />
              <ButtonGroup className="card-popovers">
                {props.sceneCount ? (
                  <PopoverCountButton
                    className="scene-count"
                    type="scene"
                    count={props.sceneCount}
                    title={t("dp.overview.scenes", { n: props.sceneCount })}
                    url={
                      props.localId
                        ? performerScenesUrl(props.localId, name)
                        : null
                    }
                  />
                ) : null}
                {props.imageCount ? (
                  <PopoverCountButton
                    className="image-count"
                    type="image"
                    count={props.imageCount}
                    title={t("dp.card.images", { n: props.imageCount })}
                    url={
                      props.localId
                        ? performerImagesUrl(props.localId, name)
                        : null
                    }
                  />
                ) : null}
              </ButtonGroup>
            </>
          ) : null
        }
        onClick={open}
      />
    </div>
  );
}
