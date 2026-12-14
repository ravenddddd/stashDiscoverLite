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
 *  - The popover count buttons link to the library's filtered lists; a
 *    source-only performer has no such page, so the row is a plain button.
 *  - Discover extras, all optional: a badge and a sub line, both plain text on
 *    one line under the name (the native age line replaces them when neither
 *    is set, worded by Stash's `media_info.performer_card.age` messages), the
 *    scene count (Stash's "N scenes" title), and the status marks: the
 *    library cloud, the followed/ignored glyphs, each inside
 *    `sdl-title-mark` and carrying Bootstrap's `mx-0`, since the title row's
 *    gap spaces them. The badge wears Stash's `rating-banner`; its
 *    colour comes from the plugin's `config/ribbon-colors`, applied inline,
 *    because upstream's banner has no per-state colour of its own.
 *  - The gender icon is its own copy (`GenderIcon.tsx`), as upstream has it;
 *    it carries the same `tip` wrapper hook.
 *  - The co-star popover arrives as `renderPartners`: a copy that imported a
 *    feature's component would stop being a copy (doc/architecture.md).
 *  - `tip` lets the caller put its own tooltip around every icon-only control
 *    (the gender, the two clouds, the count button and the status marks): the
 *    plugin's `Tip` lives under `ui/`, which a copy may not import, so the
 *    card hands each control out unwrapped when a caller supplies the wrapper.
 *    Without one, the controls keep their plain `title`.
 *  - The count row draws the scene count only: the plugin's lists never carry
 *    an image count, so upstream's image button and its words are not here.
 */
import { defaultEntityImage } from "@/lib/default-image";
import { localImage } from "@/lib/image-cache";
import { t } from "@/lib/i18n";
import { ageAtDate } from "@/lib/performer-age";
import { CountryFlag } from "../Shared/CountryFlag";
import { GridCard } from "../Shared/GridCard/GridCard";
import { PopoverCountButton } from "../Shared/PopoverCountButton";
import { performerScenesUrl } from "../../utils/navigation";
import { RIBBON_COLOR } from "@/config/ribbon-colors";
import { GenderIcon } from "./GenderIcon";
import {
  Button,
  ButtonGroup,
  Icon,
  React,
  faCloud,
  faEyeSlash,
  faRss,
} from "../../stash";

interface PerformerCardData {
  name?: string | null;
  gender?: string | null;
  image?: string | null;
  birthDate?: string | null;
  country?: string | null;
}

/** A node wearing the caller's tooltip, or a plain `title` when there is none. */
function tipped(
  node: unknown,
  label: string,
  tip?: (content: unknown, label: string) => unknown
): unknown {
  if (tip) return tip(node, label);
  return React.cloneElement(node as Record<string, unknown>, { title: label });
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

/**
 * One status mark in the card's count row.
 *
 * Wrapped in its own div for the same reason the scene card's decision button
 * is: the row is a `.btn-group`, and Bootstrap's
 * `.btn-group > .btn { flex: 1 1 auto }` would stretch a bare Button across
 * the row. Inside a wrapper it keeps its size and sits beside the counts.
 */
function StateMark(props: {
  icon: unknown;
  title: string;
  variant?: "primary" | "secondary";
  tip?: (mark: unknown, title: string) => unknown;
}): unknown {
  const mark = (
    <Button
      className="minimal"
      variant={props.variant ?? "secondary"}
      aria-label={props.title}
    >
      <Icon icon={props.icon} />
    </Button>
  );
  return (
    <div className="sdl-performer-mark">
      {tipped(mark, props.title, props.tip)}
    </div>
  );
}

export function PerformerCard(props: {
  performer: PerformerCardData;
  /** The grid's fitted width for this card; absent outside a grid. */
  cardWidth?: number;
  /** The zoom level, worn as a class the way native's card does. */
  zoomIndex?: number;
  /**
   * The card's real destination, for a middle click or a modified click. The
   * plain click still runs `onOpen` (the page's own view).
   */
  url?: string;
  /** The scene's date, for the "age at production" line. */
  ageFromDate?: string;
  /** True when the performer only exists on the source, with no local page. */
  showSourceBadge?: boolean;
  /** Opens the performer locally or on the source. */
  onOpen(): void;
  /** A short label for the line under the name (new releases, co-star, rank). */
  badge?: string | null;
  /** What the badge is about; it picks the ribbon's colour. */
  badgeTone?: "new" | "co" | "rank";
  /** The line under the name; the age line when absent. */
  sub?: unknown;
  /** The performer's scene count, shown in the native count row. */
  sceneCount?: number;
  /** The local performer id, for the count row's filtered links. */
  localId?: string | null;
  /**
   * What the scene count means here. A card from the new-releases lists counts
   * those instead of the library total, so it says so and links to the page
   * that lists them.
   */
  sceneCountUrl?: string | null;
  sceneCountTitle?: string;
  /** Who this performer appeared with, for the card's hover popover. */
  partners?: Array<{ name?: string; image?: string; href?: string }>;
  /** The caller's popover for the co-stars, when it wants one. */
  renderPartners?: (
    partners: Array<{ name?: string; image?: string; href?: string }>
  ) => unknown;
  /** The caller's tooltip around the icon controls (see the header note). */
  tip?: (content: unknown, label: string) => unknown;
  /**
   * Whether the performer is in the local library. `undefined` means "not
   * known" — the row then says nothing rather than guessing.
   */
  inLibrary?: boolean;
  /** The local record's own subscribed/ignored state, when it has one. */
  state?: "subscribed" | "ignored" | null;
  /**
   * The same state, drawn by the title instead of the count row (the scene
   * dialog's cards use this: their count row is not drawn). Separate from
   * `state` so a card can carry one, the other, or both.
   */
  titleState?: "subscribed" | "ignored" | null;
}): unknown {
  const performer = props.performer;
  const name = performer.name ?? "";
  const gender = String(performer.gender ?? "").toUpperCase();
  const image = performer.image ?? "";
  const imageSrc =
    localImage(image) || image || defaultEntityImage("performer");
  const country = String(performer.country ?? "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 2);
  const age = ageAtDate(performer.birthDate, props.ageFromDate);

  // The status marks, in the card's own count row: not in the library (the
  // cloud the scene card's performer popover already uses), followed (the
  // feed) and ignored (the struck eye), each only when it is true.
  const marks =
    props.inLibrary === false || props.state ? (
      <>
        {props.inLibrary === false ? (
          <StateMark
            icon={faCloud}
            title={t("sdl.general.notInLibrary")}
            tip={props.tip}
          />
        ) : null}
        {props.state === "subscribed" ? (
          <StateMark
            icon={faRss}
            title={t("sdl.subscription.subscribed")}
            variant="primary"
            tip={props.tip}
          />
        ) : null}
        {props.state === "ignored" ? (
          <StateMark
            icon={faEyeSlash}
            title={t("sdl.subscription.ignored")}
            tip={props.tip}
          />
        ) : null}
      </>
    ) : null;

  const open = () => props.onOpen();

  // Native's card is a link in two places and nothing else: the portrait and
  // the title open the performer, the details line and the popover row do not.
  // A card-wide click made the count row navigate too, which the native card
  // never does.
  return (
    <div className="sdl-performer-tile">
      <GridCard
        className={
          "performer-card" +
          (props.zoomIndex === undefined ? "" : ` zoom-${props.zoomIndex}`)
        }
        width={props.cardWidth}
        url={props.url || "#"}
        title={<PerformerCardTitle name={name} />}
        pretitleIcon={
          <>
            {props.showSourceBadge
              ? tipped(
                  <span
                    className="sdl-title-mark"
                    aria-label={t("sdl.general.notInLibrary")}
                  >
                    <Icon className="mx-0" icon={faCloud} />
                  </span>,
                  t("sdl.general.notInLibrary"),
                  props.tip
                )
              : null}
            {/* The cloud and the state are exclusive in practice: the state
                lives on the local record, so a source-only card has none. */}
            {props.titleState
              ? tipped(
                  <span
                    className="sdl-title-mark"
                    aria-label={t(
                      props.titleState === "subscribed"
                        ? "sdl.subscription.subscribed"
                        : "sdl.subscription.ignored"
                    )}
                  >
                    <Icon
                      className="mx-0"
                      icon={
                        props.titleState === "subscribed" ? faRss : faEyeSlash
                      }
                    />
                  </span>,
                  t(
                    props.titleState === "subscribed"
                      ? "sdl.subscription.subscribed"
                      : "sdl.subscription.ignored"
                  ),
                  props.tip
                )
              : null}
            <GenderIcon gender={gender} tip={props.tip} />
          </>
        }
        image={<PerformerCardImage name={name} src={imageSrc} />}
        overlays={
          <>
            {props.badge ? (
              // Stash's corner ribbon, the shape its rating banner is drawn
              // with; only the colour is ours, since no native class names
              // this state.
              <div
                className="rating-banner sdl-card-ribbon"
                data-sdl-ribbon={props.badgeTone ?? "new"}
                style={{ background: RIBBON_COLOR[props.badgeTone ?? "new"] }}
              >
                {props.badge}
              </div>
            ) : null}
            {country ? (
              <span className="sdl-performer-country">
                <CountryFlag
                  className="performer-card__country-flag"
                  country={country}
                  includeOverlay
                />
                <span className="performer-card__country-string">
                  {country}
                </span>
              </span>
            ) : null}
          </>
        }
        details={
          props.sub ? (
            <div className="text-truncate text-muted">{props.sub}</div>
          ) : age ? (
            <div className="performer-card__age">
              {t(
                props.ageFromDate
                  ? "native.media_info.performer_card.age_context"
                  : "native.media_info.performer_card.age",
                { age, years_old: t("native.years_old") }
              )}
            </div>
          ) : null
        }
        popovers={
          props.sceneCount || props.partners?.length || marks ? (
            <>
              <hr />
              <ButtonGroup className="card-popovers">
                {props.partners?.length && props.renderPartners
                  ? props.renderPartners(props.partners)
                  : null}
                {props.sceneCount ? (
                  <PopoverCountButton
                    className="scene-count"
                    type="scene"
                    count={props.sceneCount}
                    title={props.sceneCountTitle}
                    url={
                      props.sceneCountUrl !== undefined
                        ? props.sceneCountUrl
                        : props.localId
                          ? performerScenesUrl(props.localId, name)
                          : null
                    }
                    wrap={props.tip}
                  />
                ) : null}
                {marks}
              </ButtonGroup>
            </>
          ) : null
        }
        onClick={open}
      />
    </div>
  );
}
