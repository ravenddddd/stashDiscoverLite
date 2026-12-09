/**
 * Copied from Stash, ui/v2.5/src/components/Studios/StudioCard.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * A stash-box studio carries only an id, a name and a logo image — no scene or
 * performer counts, no parent, no favourite — so this is the native shell
 * (GridCard > logo > name). Stash's own stylesheet ships the `.studio-card*`
 * rules.
 *
 * Adaptations:
 *  - the router Link is `#`; `onOpen` handles the click (the source's studio
 *    page), the same way the performer card opens its page;
 *  - a studio without a logo shows the same video glyph Stash's default studio
 *    image carries, not a letter;
 *  - the source-only cloud and the followed/ignored marks (`sdl-title-mark`,
 *    in the title row) and the `sdl-studio-card`/`sdl-studio-fallback` hooks
 *    are the plugin's additions; the image is not lazy, since the card is
 *    drawn in the dialog rather than a long grid, and the card takes neither
 *    `cardWidth` nor `zoomIndex` for the same reason.
 */
import { t } from "@/lib/i18n";
import { localImage } from "@/lib/image-cache";
import { GridCard } from "../Shared/GridCard/GridCard";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { Icon, React, faCloud, faEyeSlash, faRss, faVideo } from "../../stash";

interface StudioCardData {
  name?: string | null;
  image?: string | null;
}

export function StudioCard(props: {
  studio: StudioCardData;
  /** The card's real destination, for a middle click or a modified click. */
  url?: string;
  /** True when the studio only exists on the source, with no local page. */
  sourceOnly?: boolean;
  /** The local record's state, drawn where the source cloud would be. */
  titleState?: "subscribed" | "ignored" | null;
  onOpen?: () => void;
}): unknown {
  const name = props.studio.name ?? "";
  const url = String(props.studio.image ?? "").trim();
  // The cache's local file first; the source URL while it is not downloaded.
  const src = localImage(url) ?? url;
  const stateTitle = props.titleState
    ? t(
        props.titleState === "subscribed"
          ? "sdl.subscription.subscribed"
          : "sdl.subscription.ignored"
      )
    : "";
  return (
    <GridCard
      className="studio-card sdl-studio-card"
      linkClassName="studio-card-header"
      url={props.url || "#"}
      title={name}
      pretitleIcon={
        <>
          {props.sourceOnly ? (
            <span
              className="sdl-title-mark"
              title={t("sdl.general.notInLibrary")}
              aria-label={t("sdl.general.notInLibrary")}
            >
              <Icon className="mx-0" icon={faCloud} />
            </span>
          ) : null}
          {props.titleState ? (
            <span
              className="sdl-title-mark"
              title={stateTitle}
              aria-label={stateTitle}
            >
              <Icon
                className="mx-0"
                icon={props.titleState === "subscribed" ? faRss : faEyeSlash}
              />
            </span>
          ) : null}
        </>
      }
      image={
        src ? (
          <img className="studio-card-image" alt={name} src={src} />
        ) : (
          <span className="sdl-studio-fallback" aria-hidden="true">
            <Icon icon={faVideo} />
          </span>
        )
      }
      onClick={props.onOpen ?? (() => undefined)}
    />
  );
}
