/**
 * The performer head, shared by the floating performer modal and the performer
 * filter view: avatar with the country flag, name, aliases, gender · age and a
 * statistics line.
 *
 * The avatar pager is the modal's alone: a stash-box performer may have several
 * portraits, and the arrows sit outside the avatar's left and right edges.
 */
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import { cacheImage } from "../bridge";
import { defaultPerformerImage } from "@/lib/default-performer-image";

export interface PerformerDetail {
  gender?: string | null;
  birth_date?: string | null;
  birthdate?: string | null;
  alias_list?: string[] | null;
  aliases?: string[] | null;
  images?: Array<{ url?: string }> | null;
  country?: string | null;
}

export interface PerfHeadProps {
  /** Extra classes on the head (the filter views add `has-back`). */
  className?: string;
  /** Nodes appended to the head, after the info block. */
  children?: unknown;
  name?: string;
  image?: string;
  stashId?: string;
  endpoint?: string;
  /** The floating modal adds its own head class. */
  modal?: boolean;
  stat?: string;
  /** The profile, once the box answered; null while it loads. */
  detail?: PerformerDetail | null;
  /** The modal lets the reader page through several portraits. */
  pager?: boolean;
}

/** The gender label in the reader's language; an unknown value passes through. */
export function genderLabel(gender: string | null | undefined): string {
  const key = `dp.gender.${String(gender || "").toUpperCase()}`;
  const text = t(key);
  return text === key ? String(gender || "") : text;
}

const GENDER_SYMBOLS: Record<string, string> = {
  FEMALE: "♀",
  MALE: "♂",
  TRANSGENDER_FEMALE: "⚧",
  TRANSGENDER_MALE: "⚧",
  INTERSEX: "⚥",
  NON_BINARY: "⚦",
};

/** The colour class the glyph carries for its category. */
function genderClass(gender: string | null | undefined): string {
  const text = String(gender || "").toUpperCase();
  return text.includes("TRANS") || text === "NON_BINARY" || text === "INTERSEX"
    ? "gm-x"
    : text === "MALE"
      ? "gm-m"
      : "gm-f";
}

/** The glyph a gender category maps to, or undefined when there is none. */
export function genderSymbol(
  gender: string | null | undefined
): string | undefined {
  return GENDER_SYMBOLS[String(gender || "").toUpperCase()];
}

/** The coloured gender glyph on its own (the ignored manager uses it). */
export function GenderGlyph(props: { gender?: string | null }): unknown {
  const text = String(props.gender || "").toUpperCase();
  const symbol = genderSymbol(props.gender);
  if (!symbol) return null;
  return (
    <span className={`sdr-dp-gm ${genderClass(props.gender)}`} title={text}>
      {symbol}
    </span>
  );
}

/** Age in whole years from an ISO birth date, or null when it is unusable. */
export function ageFromBirth(value: string | null | undefined): number | null {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(value || ""));
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const now = new Date();
  let age = now.getFullYear() - year;
  if (
    now.getMonth() + 1 < month ||
    (now.getMonth() + 1 === month && now.getDate() < day)
  ) {
    age--;
  }
  return age > 0 && age < 130 ? age : null;
}

/** ISO 3166-1 alpha-2, from a code or from a full country name. */
export function countryIso(country: string | null | undefined): string {
  if (!country) return "";
  const upper = String(country).trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(upper)) return upper;
  const names: Record<string, string> = {
    JAPAN: "JP",
    "SOUTH KOREA": "KR",
    KOREA: "KR",
    CHINA: "CN",
    TAIWAN: "TW",
    "HONG KONG": "HK",
    "UNITED STATES": "US",
    USA: "US",
    "UNITED KINGDOM": "GB",
    UK: "GB",
    ENGLAND: "GB",
    FRANCE: "FR",
    GERMANY: "DE",
    ITALY: "IT",
    SPAIN: "ES",
    RUSSIA: "RU",
    "CZECH REPUBLIC": "CZ",
    THAILAND: "TH",
    VIETNAM: "VN",
    INDONESIA: "ID",
    INDIA: "IN",
    PHILIPPINES: "PH",
    MALAYSIA: "MY",
    SINGAPORE: "SG",
    CANADA: "CA",
    AUSTRALIA: "AU",
    BRAZIL: "BR",
    MEXICO: "MX",
    NETHERLANDS: "NL",
    POLAND: "PL",
    SWEDEN: "SE",
    UKRAINE: "UA",
    "NEW ZEALAND": "NZ",
  };
  return names[upper] || "";
}

/** The portrait URLs the detail offers, deduplicated. */
function portraitUrls(detail: PerformerDetail | null | undefined): string[] {
  const urls: string[] = [];
  for (const image of detail?.images || []) {
    const url = image?.url;
    if (url && !urls.includes(url)) urls.push(url);
  }
  return urls;
}

function Flag(props: { country: string }): unknown {
  const [failed, setFailed] = React.useState(false);
  const iso = countryIso(props.country);
  if (!iso) return null;
  return (
    <span className="sdr-dp-pfflag" title={props.country}>
      {failed ? (
        iso
      ) : (
        <img
          src={`https://flagcdn.com/w40/${iso.toLowerCase()}.png`}
          alt={iso}
          onError={() => setFailed(true)}
        />
      )}
    </span>
  );
}

function GenderLine(props: { detail: PerformerDetail }): unknown {
  const gender = props.detail.gender;
  const birth = props.detail.birth_date || props.detail.birthdate;
  const age = birth ? ageFromBirth(birth) : null;
  const symbol = GENDER_SYMBOLS[String(gender || "").toUpperCase()];
  return (
    <div className="sdr-dp-pfmeta sdr-dp-pfgender">
      {gender ? (
        <span className="sdr-dp-pfsex">
          {symbol ? (
            <span
              className={`sdr-dp-gm ${genderClass(gender)}`}
              title={String(gender).toUpperCase()}
            >
              {symbol}
            </span>
          ) : null}
          {genderLabel(gender)}
        </span>
      ) : null}
      {gender && (age || birth) ? " · " : null}
      {age ? t("dp.perf.age", { n: age }) : null}
      {age && birth ? " · " : null}
      {birth ? t("dp.perf.born", { date: String(birth).slice(0, 10) }) : null}
    </div>
  );
}

function Aliases(props: { detail: PerformerDetail }): unknown {
  const aliases = props.detail.alias_list || props.detail.aliases;
  if (!aliases?.length) {
    return <div className="sdr-dp-pfmeta sdr-dp-pfalias" />;
  }
  return (
    <div className="sdr-dp-pfmeta sdr-dp-pfalias">
      {t("dp.perf.aliases", { names: aliases.slice(0, 3).join(" / ") })}
      {aliases.length > 3 ? (
        <>
          {" "}
          <span className="sdr-find-badge">{`+${aliases.length - 3}`}</span>
        </>
      ) : null}
    </div>
  );
}

export function PerfHead(props: PerfHeadProps): unknown {
  const urls = portraitUrls(props.detail);
  const [idx, setIdx] = React.useState(0);
  const [loading, setLoading] = React.useState(false);
  const avatar = React.useRef<HTMLImageElement | null>(null);
  const url = urls.length
    ? (urls[Math.min(idx, urls.length - 1)] as string)
    : props.image || "";

  React.useLayoutEffect(() => {
    if (avatar.current) {
      cacheImage(avatar.current, url, defaultPerformerImage());
    }
  }, [url, props.name]);

  const show = (next: number) => {
    const clamped = Math.max(0, Math.min(urls.length - 1, next));
    if (clamped === idx) return;
    setIdx(clamped);
    setLoading(true);
  };
  const multi = props.pager && urls.length > 1;

  return (
    <div
      className={`sdr-dp-pfhead${props.modal ? " sdr-dp-modal-head" : ""}${
        props.className ? ` ${props.className}` : ""
      }`}
    >
      <div className="sdr-dp-pfav">
        <div className="sdr-dp-pfpic">
          <img
            ref={avatar}
            className="sdr-dp-pfavatar"
            alt={props.name || ""}
            onLoad={() => setLoading(false)}
            onError={() => setLoading(false)}
          />
          {props.detail?.country ? (
            <Flag country={props.detail.country} />
          ) : null}
        </div>
        {multi ? (
          <button
            type="button"
            className="sdr-dp-avnav prev"
            title={t("dp.perf.prevAvatar")}
            aria-label={t("dp.perf.prevAvatar")}
            disabled={idx === 0}
            onClick={() => show(idx - 1)}
          >
            ❮
          </button>
        ) : null}
        {multi ? (
          <button
            type="button"
            className="sdr-dp-avnav next"
            title={t("dp.perf.nextAvatar")}
            aria-label={t("dp.perf.nextAvatar")}
            disabled={idx >= urls.length - 1}
            onClick={() => show(idx + 1)}
          >
            ❯
          </button>
        ) : null}
        {multi ? (
          <span className="sdr-perf-badge sdr-dp-avcount">
            {`${idx + 1}/${urls.length}`}
          </span>
        ) : null}
        {multi ? (
          <span className={`sdr-dp-avload${loading ? " on" : ""}`}>
            <i />
          </span>
        ) : null}
      </div>
      <div className="sdr-dp-pfinfo">
        <div className="sdr-dp-pfname">
          {props.name || t("dp.overview.unknown")}
        </div>
        <Aliases detail={props.detail || {}} />
        <GenderLine detail={props.detail || {}} />
        <div className="sdr-dp-pfmeta sdr-dp-pfstat">{props.stat || ""}</div>
      </div>
      {props.children}
    </div>
  );
}

/** Mounts the head into `container` (the content area, or a test). */
