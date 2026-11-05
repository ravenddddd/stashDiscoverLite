/**
 * DOM atoms shared by the pieces of the tab that still build their markup by
 * hand: the fallback-panel helpers, the find block and the import dialog.
 *
 * Convention: solid buttons are actions, outlined chips are status.
 */
import { t } from "@/lib/i18n";
import { sessionState as _state } from "../state/session";

export function makeChip(text: string, kind?: string): HTMLElement {
  const chip = document.createElement("span");
  chip.className = "sdr-chip" + (kind ? ` sdr-chip--${kind}` : "");
  chip.textContent = text;
  return chip;
}

export function makePanelBtn(
  label: string,
  kind?: string,
  size?: string
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  const height =
    size === "sm" ? "sdr-btn-sm" : size === "md" ? "sdr-btn-md" : "sdr-btn-lg";
  button.className = `sdr-btn ${height} sdr-btn-${kind || "secondary"}`;
  button.textContent = label;
  return button;
}

// ─── Panel atoms ──────────────────────────────────────────────────────────

const ICON_WARN =
  "M256 32c14.2 0 27.3 7.5 34.5 19.8l216 368c7.3 12.4 7.3 27.7 .2 40.1S486.3 480 472 480L40 480c-14.3 0-27.6-7.7-34.7-20.1s-7-27.8 .2-40.1l216-368C228.7 39.5 241.8 32 256 32zm0 128c-13.3 0-24 10.7-24 24l0 112c0 13.3 10.7 24 24 24s24-10.7 24-24l0-112c0-13.3-10.7-24-24-24zm32 224a32 32 0 1 0 -64 0 32 32 0 1 0 64 0z";
const ICON_INFO =
  "M256 512A256 256 0 1 0 256 0a256 256 0 1 0 0 512zM216 336l24 0 0-64-24 0c-13.3 0-24-10.7-24-24s10.7-24 24-24l48 0c13.3 0 24 10.7 24 24l0 88 8 0c13.3 0 24 10.7 24 24s-10.7 24-24 24l-80 0c-13.3 0-24-10.7-24-24s10.7-24 24-24zm40-208a32 32 0 1 1 0 64 32 32 0 1 1 0-64z";
const ICON_DANGER =
  "M256 512A256 256 0 1 0 256 0a256 256 0 1 0 0 512zm0-384c13.3 0 24 10.7 24 24l0 112c0 13.3-10.7 24-24 24s-24-10.7-24-24l0-112c0-13.3 10.7-24 24-24zM224 352a32 32 0 1 1 64 0 32 32 0 1 1 -64 0z";

const PANEL_TITLE_KEYS: Record<string, string> = {
  loading: "panel.loading.title",
  "net-fail": "panel.netFail.title",
  "no-box": "panel.noBox.title",
  "no-ids": "panel.noIds.title",
  "no-match": "panel.noMatch.title",
  "ignored-hidden": "panel.ignoredHidden.title",
  fatal: "panel.fatal.title",
};

/** The heading of a fallback panel, keyed off the view state. */
export function panelTitle(vs: string): string {
  if (vs === "empty") {
    return _state.droppedByWindow > 0
      ? t("panel.empty.titleWindow")
      : t("panel.empty.titleNone");
  }
  // While a search is active, "all ignored" is not what is hiding the rows.
  if (vs === "ignored-hidden" && (_state.searchQuery || "").trim()) {
    return t("panel.noMatch.title");
  }
  return t(PANEL_TITLE_KEYS[vs] ?? "panel.loading.title");
}

export function panelIcon(kind: "warn" | "danger" | "info"): HTMLElement {
  const path =
    kind === "warn" ? ICON_WARN : kind === "danger" ? ICON_DANGER : ICON_INFO;
  const span = document.createElement("span");
  span.className = `sdr-panel-icon sdr-panel-icon--${kind}`;
  span.innerHTML = `<svg viewBox="0 0 512 512" aria-hidden="true"><path fill="currentColor" d="${path}"></path></svg>`;
  return span;
}

export function panelDesc(text: string): HTMLElement {
  const element = document.createElement("div");
  element.className = "sdr-panel-desc";
  element.textContent = text;
  return element;
}

export function panelNote(
  text: string,
  withSpinner?: boolean,
  isError?: boolean
): HTMLElement {
  const element = document.createElement("div");
  element.className =
    "sdr-find-note" + (isError ? " sdr-find-note--error" : "");
  if (withSpinner) {
    const spinner = document.createElement("div");
    spinner.className = "sdr-spinner sdr-spinner-sm";
    element.appendChild(spinner);
  }
  const label = document.createElement("span");
  label.textContent = text;
  element.appendChild(label);
  return element;
}

/** One row per source: dot + name + status text. */
export function buildSourceRow(
  name: string,
  dotKind: string,
  statusText: string,
  statusWarn?: boolean
): HTMLElement {
  const row = document.createElement("div");
  row.className = "sdr-src-row";
  const dot = document.createElement("span");
  dot.className = `sdr-src-dot sdr-src-dot--${dotKind}`;
  const nameElement = document.createElement("span");
  nameElement.className = "sdr-src-name";
  nameElement.textContent = name;
  const status = document.createElement("span");
  status.className =
    "sdr-src-status" + (statusWarn ? " sdr-src-status--warn" : "");
  status.textContent = statusText;
  row.appendChild(dot);
  row.appendChild(nameElement);
  row.appendChild(status);
  return row;
}

// ─── Glyphs shared by the find block and the scene modal ──────────────────

/** The accordion caret on a find result. */
export const FIND_CARET_SVG =
  '<svg viewBox="0 0 320 512" aria-hidden="true"><path fill="currentColor" d="' +
  "M140.3 376.8c12.6 10.2 31.1 9.5 42.8-2.2l128-128c9.2-9.2 11.9-22.9 6.9-34.9S301.4 192 288.5 192" +
  'l-256 0c-12.9 0-24.6 7.8-29.6 19.8S.7 237.5 9.9 246.6l128 128 2.4 2.2z"></path></svg>';

/** The classic external-link mark (box + arrow leaving the top-right corner). */
export const FIND_EXT_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>' +
  '<polyline points="15 3 21 3 21 9"></polyline>' +
  '<line x1="10" y1="14" x2="21" y2="3"></line></svg>';
