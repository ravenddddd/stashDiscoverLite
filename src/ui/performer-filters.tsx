/**
 * The performers view's discovery filters, as the films toolbar's 34px
 * icon buttons: the library, the gender bucket and the other genders.
 *
 * The gender button cycles male → female → both; its glyph says which bucket
 * is on screen and its tooltip names it. The other two are plain switches.
 * The local list's library switch is a fact of the list, not a choice, so it
 * is drawn on and disabled with its own sentence — the same shape the cache
 * switch uses when a surface is cache-only by nature.
 */
import type {
  PerformerFilter,
  PerformerGender,
} from "@/config/performer-filter";
import { nextPerformerGender } from "@/config/performer-filter";
import { t } from "@/lib/i18n";
import {
  Button,
  faBox,
  faMars,
  faTransgender,
  faVenus,
  faVenusMars,
  Icon,
  OverlayTrigger,
  Tooltip,
} from "@/native/stash";
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
import { React } from "@/ui/react";

const GENDER_ICON = {
  female: faVenus,
  male: faMars,
  both: faVenusMars,
} as const;

/** The words the gender button's tooltip uses. */
export function genderLabel(gender: PerformerGender): string {
  if (gender === "both") return t("dp.perfFilter.gender.both");
  return t("dp.perfFilter.gender.only", {
    name: t(
      gender === "female"
        ? "dp.perfFilter.gender.female"
        : "dp.perfFilter.gender.male"
    ),
  });
}

export function PerformerGenderButton(props: {
  gender: PerformerGender;
  onSelect(gender: PerformerGender): void;
}): unknown {
  const label = genderLabel(props.gender);
  return (
    <OverlayTrigger
      overlay={<Tooltip id="sdl-perf-gender-tip">{label}</Tooltip>}
    >
      <Button
        variant={props.gender === "both" ? "primary" : "secondary"}
        className="sdl-perf-toggle"
        data-sdl-perf-gender={props.gender}
        aria-pressed={props.gender !== "both"}
        aria-label={label}
        onClick={() => props.onSelect(nextPerformerGender(props.gender))}
      >
        <Icon icon={GENDER_ICON[props.gender]} />
      </Button>
    </OverlayTrigger>
  );
}

export function PerformerTransButton(props: {
  trans: boolean;
  onSelect(trans: boolean): void;
}): unknown {
  const label = t(
    props.trans ? "dp.perfFilter.trans.on" : "dp.perfFilter.trans.off"
  );
  return (
    <OverlayTrigger
      overlay={<Tooltip id="sdl-perf-trans-tip">{label}</Tooltip>}
    >
      <Button
        variant={props.trans ? "primary" : "secondary"}
        className="sdl-perf-toggle"
        data-sdl-perf-trans={props.trans ? "1" : "0"}
        aria-pressed={props.trans}
        aria-label={label}
        onClick={() => props.onSelect(!props.trans)}
      >
        <Icon icon={faTransgender} />
      </Button>
    </OverlayTrigger>
  );
}

export function PerformerLibraryButton(props: {
  lib: boolean;
  locked?: boolean;
  onSelect(lib: boolean): void;
}): unknown {
  const label = t(
    props.locked
      ? "dp.perfFilter.lib.locked"
      : props.lib
        ? "dp.perfFilter.lib.on"
        : "dp.perfFilter.lib.off"
  );
  return (
    <OverlayTrigger overlay={<Tooltip id="sdl-perf-lib-tip">{label}</Tooltip>}>
      {props.locked ? (
        // A disabled Bootstrap button swallows pointer events, so the tooltip
        // hangs on this wrapper instead of the button itself.
        <span className="sdl-locked-toggle">
          <Button
            variant="primary"
            className="sdl-perf-toggle"
            data-sdl-perf-lib="1"
            aria-pressed={true}
            aria-label={label}
            disabled
          >
            <Icon icon={faBox} />
          </Button>
        </span>
      ) : (
        <Button
          variant={props.lib ? "primary" : "secondary"}
          className="sdl-perf-toggle"
          data-sdl-perf-lib={props.lib ? "1" : "0"}
          aria-pressed={props.lib}
          aria-label={label}
          onClick={() => props.onSelect(!props.lib)}
        >
          <Icon icon={faBox} />
        </Button>
      )}
    </OverlayTrigger>
  );
}

/** The three controls, in the toolbar's order. */
export function PerformerFilterButtons(props: {
  filter: PerformerFilter;
  /** The local list holds library performers by definition. */
  libraryLocked?: boolean;
  onGender(gender: PerformerGender): void;
  onTrans(trans: boolean): void;
  onLibrary(lib: boolean): void;
}): unknown {
  return (
    <>
      <PerformerLibraryButton
        lib={props.filter.lib}
        locked={props.libraryLocked}
        onSelect={props.onLibrary}
      />
      <PerformerGenderButton
        gender={props.filter.gender}
        onSelect={props.onGender}
      />
      <PerformerTransButton
        trans={props.filter.trans}
        onSelect={props.onTrans}
      />
    </>
  );
}
