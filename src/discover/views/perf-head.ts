/**
 * The performer head, shared by the floating performer modal and the performer
 * filter view: avatar with the country flag, name, aliases, gender · age and a
 * statistics line.
 *
 * The avatar pager is the modal's alone: a stash-box performer may have several
 * portraits, and the arrows sit outside the avatar's left and right edges.
 */
import { t } from "@/lib/i18n";
import { cacheImage } from "../bridge";
import { el, letterAvatar } from "../ui/dom";

export interface HeadParts {
  head: HTMLElement;
  av: HTMLElement;
  avatar: HTMLImageElement;
  flag: HTMLElement;
  aliasLine: HTMLElement;
  genderLine: HTMLElement;
  statLine: HTMLElement;
  info: HTMLElement;
}

export interface HeadOptions {
  name?: string;
  image?: string;
  stashId?: string;
  endpoint?: string;
  /** The floating modal adds its own head class. */
  modal?: boolean;
  stat?: string;
}

/** The gender label in the reader's language; an unknown value passes through. */
export function genderLabel(gender: string | null | undefined): string {
  const key = `dp.gender.${String(gender || "").toUpperCase()}`;
  const text = t(key);
  return text === key ? String(gender || "") : text;
}

/** The gender glyph: coloured by category, as a title-carrying span. */
export function genderNode(
  gender: string | null | undefined
): HTMLElement | null {
  const symbols: Record<string, string> = {
    FEMALE: "♀",
    MALE: "♂",
    TRANSGENDER_FEMALE: "⚧",
    TRANSGENDER_MALE: "⚧",
    INTERSEX: "⚥",
    NON_BINARY: "⚦",
  };
  const text = String(gender || "").toUpperCase();
  const symbol = symbols[text];
  if (!symbol) return null;
  const node = document.createElement("span");
  node.className =
    "sdr-dp-gm" +
    (text.includes("TRANS") || text === "NON_BINARY" || text === "INTERSEX"
      ? " gm-x"
      : text === "MALE"
        ? " gm-m"
        : " gm-f");
  node.textContent = symbol;
  node.title = text;
  return node;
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

export function buildPerfHead(options: HeadOptions): HeadParts {
  const head = el(
    "div",
    `sdr-dp-pfhead${options.modal ? " sdr-dp-modal-head" : ""}`
  );
  const avatarWrap = el("div", "sdr-dp-pfav");
  // The inner box holds the avatar and flag; the outer one leaves room for the
  // modal's pager arrows.
  const picture = el("div", "sdr-dp-pfpic");
  const avatar = document.createElement("img");
  avatar.className = "sdr-dp-pfavatar";
  avatar.alt = options.name || "";
  cacheImage(avatar, options.image || "", letterAvatar(options.name));
  picture.appendChild(avatar);
  const flag = el("span", "sdr-dp-pfflag");
  flag.style.display = "none";
  picture.appendChild(flag);
  avatarWrap.appendChild(picture);
  head.appendChild(avatarWrap);

  const info = el("div", "sdr-dp-pfinfo");
  info.appendChild(
    el("div", "sdr-dp-pfname", options.name || t("dp.overview.unknown"))
  );
  const aliasLine = el("div", "sdr-dp-pfmeta sdr-dp-pfalias");
  info.appendChild(aliasLine);
  const genderLine = el("div", "sdr-dp-pfmeta sdr-dp-pfgender");
  info.appendChild(genderLine);
  const statLine = el("div", "sdr-dp-pfmeta sdr-dp-pfstat");
  if (options.stat) statLine.textContent = options.stat;
  info.appendChild(statLine);
  head.appendChild(info);

  return {
    head,
    av: avatarWrap,
    avatar,
    flag,
    aliasLine,
    genderLine,
    statLine,
    info,
  };
}

export interface AvatarPager {
  urls: string[];
  idx: number;
}

/** The portrait pager; the returned index is the "last viewed" one. */
export function buildAvatarPager(
  parts: HeadParts,
  images: Array<{ url?: string }> | null | undefined
): AvatarPager {
  const urls: string[] = [];
  for (const image of images || []) {
    const url = image?.url;
    if (url && !urls.includes(url)) urls.push(url);
  }
  const pager: AvatarPager = { urls, idx: 0 };
  if (!urls.length) return pager;
  cacheImage(parts.avatar, urls[0] as string, "");
  if (urls.length < 2) return pager;

  const previous = el("button", "sdr-dp-avnav prev", "❮") as HTMLButtonElement;
  const next = el("button", "sdr-dp-avnav next", "❯") as HTMLButtonElement;
  previous.type = "button";
  next.type = "button";
  previous.title = t("dp.perf.prevAvatar");
  next.title = t("dp.perf.nextAvatar");
  previous.setAttribute("aria-label", previous.title);
  next.setAttribute("aria-label", next.title);

  // The count badge mirrors the scene performer card's age badge; the loading
  // bar sits inside the avatar's lower edge and hides on load or error.
  const count = el("span", "sdr-perf-badge sdr-dp-avcount");
  const loading = el("span", "sdr-dp-avload");
  loading.appendChild(document.createElement("i"));
  const hideLoading = () => loading.classList.remove("on");
  parts.avatar.addEventListener("load", hideLoading);
  parts.avatar.addEventListener("error", hideLoading);

  const show = (index: number) => {
    const idx = Math.max(0, Math.min(urls.length - 1, index));
    if (idx !== pager.idx || !parts.avatar.getAttribute("src")) {
      loading.classList.add("on");
    }
    pager.idx = idx;
    cacheImage(parts.avatar, urls[idx] as string, "");
    previous.disabled = idx === 0;
    next.disabled = idx === urls.length - 1;
    count.textContent = `${idx + 1}/${urls.length}`;
  };
  previous.addEventListener("click", () => show(pager.idx - 1));
  next.addEventListener("click", () => show(pager.idx + 1));
  parts.av.appendChild(previous);
  parts.av.appendChild(next);
  parts.av.appendChild(count);
  parts.av.appendChild(loading);
  show(0);
  return pager;
}

interface PerformerDetail {
  gender?: string | null;
  birth_date?: string | null;
  birthdate?: string | null;
  alias_list?: string[] | null;
  aliases?: string[] | null;
  images?: Array<{ url?: string }> | null;
  country?: string | null;
}

/**
 * Fills the head from a full profile.
 *
 * The gender line is built from nodes rather than a joined string because the
 * symbol carries its own colour; " · " keeps the one-line look. A missing birth
 * date drops the whole segment instead of leaving a dangling separator.
 */
export function fillPerfDetail(
  parts: HeadParts,
  profile: PerformerDetail | null | undefined
): void {
  if (!profile) return;
  const line = parts.genderLine;
  line.textContent = "";
  const nodes: Node[] = [];
  if (profile.gender) {
    const sex = document.createElement("span");
    sex.className = "sdr-dp-pfsex";
    const glyph = genderNode(profile.gender);
    if (glyph) sex.appendChild(glyph);
    sex.appendChild(document.createTextNode(genderLabel(profile.gender)));
    nodes.push(sex);
  }
  const birth = profile.birth_date || profile.birthdate;
  const age = birth ? ageFromBirth(birth) : null;
  if (age) nodes.push(document.createTextNode(t("dp.perf.age", { n: age })));
  if (birth) {
    nodes.push(
      document.createTextNode(
        t("dp.perf.born", { date: String(birth).slice(0, 10) })
      )
    );
  }
  nodes.forEach((node, index) => {
    if (index) line.appendChild(document.createTextNode(" · "));
    line.appendChild(node);
  });

  const aliases = profile.alias_list || profile.aliases;
  if (aliases?.length) {
    // Only three fit; the rest collapse into a +N badge, matching the performer
    // card's alias rule.
    parts.aliasLine.textContent = t("dp.perf.aliases", {
      names: aliases.slice(0, 3).join(" / "),
    });
    if (aliases.length > 3) {
      parts.aliasLine.appendChild(document.createTextNode(" "));
      const more = document.createElement("span");
      more.className = "sdr-find-badge";
      more.textContent = `+${aliases.length - 3}`;
      parts.aliasLine.appendChild(more);
    }
  }

  const first = profile.images?.[0]?.url;
  if (first) cacheImage(parts.avatar, first, "");

  const iso = countryIso(profile.country);
  if (iso) {
    // The flag is a flagcdn image with a text fallback, the same as the scene
    // performer card's.
    parts.flag.title = String(profile.country);
    parts.flag.textContent = "";
    const flagImage = document.createElement("img");
    flagImage.src = `https://flagcdn.com/w40/${iso.toLowerCase()}.png`;
    flagImage.alt = iso;
    flagImage.onerror = () => {
      parts.flag.textContent = iso;
      flagImage.remove();
    };
    parts.flag.appendChild(flagImage);
    parts.flag.style.display = "";
  }
}
