/**
 * The small performer card the overview and the follow view both use: an
 * avatar with the followed heart, a name and a subtitle, and an optional badge.
 *
 * It also carries the performer's selection item, so a mixed selection in the
 * overview shares one set with the scene cards.
 */
import { t } from "@/lib/i18n";
import { pageState as state } from "../state";
import { el, icons as I, letterAvatar } from "./dom";

export interface MiniCardOptions {
  name?: string;
  image?: string;
  stashId?: string;
  endpoint?: string;
  aliases?: string[];
  localId?: string | null;
  sub?: string;
  badge?: string;
  badgeKind?: string;
  badgeTitle?: string;
  heart?: boolean;
  onClick?: (event: Event, card: HTMLElement) => void;
}

export function miniPerfCard(options: MiniCardOptions): HTMLElement {
  const card = el("div", `sdr-dp-mini${options.heart ? " is-followed" : ""}`);
  // The avatar is wrapped so the followed heart can sit on its border.
  const avatar = el("div", "sdr-dp-mini-ava");
  const image = document.createElement("img");
  image.loading = "lazy";
  image.alt = options.name || "";
  const bridge = (
    window as Window & {
      SDR?: {
        cacheImage(img: HTMLImageElement, url: string, fallback: string): void;
      };
    }
  ).SDR;
  bridge?.cacheImage(image, options.image || "", letterAvatar(options.name));
  avatar.appendChild(image);
  if (options.heart)
    avatar.appendChild(el("span", "sdr-mini-heart", I.heartFill));
  card.appendChild(avatar);

  const text = el("div", null);
  text.style.minWidth = "0";
  text.appendChild(
    el("div", "sdr-dp-mini-name", options.name || t("dp.overview.unknown"))
  );
  if (options.sub) text.appendChild(el("div", "sdr-dp-mini-sub", options.sub));
  card.appendChild(text);

  if (options.badge) {
    const badge = el(
      "span",
      `sdr-dp-mini-badge${options.badgeKind ? ` ${options.badgeKind}` : ""}`,
      options.badge
    );
    if (options.badgeTitle) badge.title = options.badgeTitle;
    card.appendChild(badge);
  }
  if (options.onClick) {
    card.addEventListener("click", (event) => options.onClick?.(event, card));
  }
  // Performers are selectable too: wrapped as a performer item so the mixed
  // selection in the overview shares one set with the scene cards.
  if (options.stashId) {
    const latest = state.d.latest as
      | { source?: { endpoint: string } }
      | undefined;
    (card as HTMLElement & { __sdrItem?: unknown }).__sdrItem = {
      __kind: "performer",
      endpoint: options.endpoint || latest?.source?.endpoint || "",
      performer: {
        stashId: options.stashId,
        name: options.name || "",
        image: options.image || "",
        aliases: options.aliases || [],
        localId: options.localId || null,
      },
    };
  }
  return card;
}
