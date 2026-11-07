/**
 * The scene-card badge preferences: studio name, duration, and which corner the
 * badge column sits in. Each is written as a data attribute so the stylesheet
 * can react without rebuilding cards.
 */
import { dpPrefs, pageState as state } from "../state";

export function dpStudioBadge(): "tl" | "tr" | "none" {
  const value = dpPrefs().studioBadge;
  if (value === "tl") return "tl";
  if (value === "none" || value === 0 || value === false) return "none";
  return "tr";
}

export function dpDurBadge(): "none" | "badge" | "text" {
  const value = dpPrefs().durBadge;
  return value === "none" || value === "badge" ? value : "text";
}

/** Where the badge column sits: top-left or bottom-left. */
export function dpBadgePos(): "bl" | "tl" {
  return dpPrefs().badgePos === "bl" ? "bl" : "tl";
}

/**
 * Writes the three attributes onto `nodes`, or onto the page and every open
 * modal when no nodes are given (a modal that is not in the DOM yet passes
 * itself).
 */
export function applyBadgePrefs(nodes?: HTMLElement[]): void {
  const list = nodes ?? [];
  if (!nodes) {
    if (state.refs.page) list.push(state.refs.page);
    for (const modal of document.querySelectorAll<HTMLElement>(
      ".sdr-dp-modal-scenes"
    )) {
      list.push(modal);
    }
  }
  for (const node of list) {
    node.setAttribute("data-studio-badge", dpStudioBadge());
    node.setAttribute("data-dur-badge", dpDurBadge());
    node.setAttribute("data-badge-pos", dpBadgePos());
  }
}
