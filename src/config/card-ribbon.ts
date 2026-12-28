/**
 * The scene card's ribbon: which status the corner shows, in priority order.
 *
 * A cover has one ribbon slot, and the card's popover row already lists every
 * status mark. The reader picks the order the kinds are tried in and may
 * switch any of them off — the first enabled kind that applies paints the
 * ribbon. The remaining kinds stay in the popover, so switching one off never
 * hides the fact, only the ribbon.
 *
 * The list lives in the plugin settings under `cardRibbon` as JSON, the shape
 * `overviewLayout` uses. A missing or unreadable value is the default; a kind
 * missing from a saved list is appended switched on, so a new kind reaches
 * readers who never reopen the dialog.
 */
import { pluginSettingsSnapshot } from "@/config/plugin-settings";
import { normalizeSceneState } from "@/config/scene-state";
import { settingDefault } from "@/config/settings-registry";

const RIBBON_KINDS = ["preview", "wanted", "hidden", "owned", "rank"] as const;

export type RibbonKind = (typeof RIBBON_KINDS)[number];

export interface RibbonEntry {
  kind: RibbonKind;
  enabled: boolean;
}

/** Each kind's own name: the dialog row and the ribbon's word. */
export const RIBBON_LABEL: Record<RibbonKind, string> = {
  preview: "sdl.scenes.card.ribbon.unreleased",
  wanted: "sdl.decision.wanted",
  hidden: "sdl.decision.hidden",
  owned: "sdl.filter.library.owned",
  rank: "sdl.scenes.mode.trending",
};

/** One line under each name in the dialog, in Stash's settings-row shape. */
export const RIBBON_SUB: Record<RibbonKind, string> = {
  preview: "sdl.settings.browsing.cardRibbon.sub.preview",
  wanted: "sdl.settings.browsing.cardRibbon.sub.wanted",
  hidden: "sdl.settings.browsing.cardRibbon.sub.hidden",
  owned: "sdl.settings.browsing.cardRibbon.sub.owned",
  rank: "sdl.settings.browsing.cardRibbon.sub.rank",
};

export const DEFAULT_CARD_RIBBON: readonly RibbonEntry[] = settingDefault(
  "cardRibbon"
) as RibbonEntry[];

/** The default order with every kind on, for a caller with no reader's list. */
export const DEFAULT_RIBBON_KINDS: readonly RibbonKind[] =
  DEFAULT_CARD_RIBBON.filter((entry) => entry.enabled).map(
    (entry) => entry.kind
  );

function isRibbonKind(value: unknown): value is RibbonKind {
  return (RIBBON_KINDS as readonly unknown[]).includes(value);
}

function defaultEntries(): RibbonEntry[] {
  return DEFAULT_CARD_RIBBON.map((entry) => ({ ...entry }));
}

function asList(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  try {
    return raw.trim() ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The stored list, checked: unknown kinds and repeats are dropped, a missing
 * kind is appended switched on, and anything that is not a list is the
 * default.
 */
export function parseCardRibbon(raw: unknown): RibbonEntry[] {
  const data = asList(raw);
  if (!Array.isArray(data)) return defaultEntries();
  const seen = new Set<RibbonKind>();
  const out: RibbonEntry[] = [];
  for (const entry of data) {
    const row = entry as { kind?: unknown; enabled?: unknown } | null;
    const kind = normalizeSceneState(String(row?.kind ?? ""));
    if (!isRibbonKind(kind) || seen.has(kind)) continue;
    seen.add(kind);
    out.push({ kind, enabled: row?.enabled !== false });
  }
  for (const kind of RIBBON_KINDS) {
    if (!seen.has(kind)) out.push({ kind, enabled: true });
  }
  return out;
}

/** The kinds that may paint the ribbon, in the reader's order. */
export function enabledRibbonKinds(raw: unknown): RibbonKind[] {
  return parseCardRibbon(raw)
    .filter((entry) => entry.enabled)
    .map((entry) => entry.kind);
}

/** Moves one entry, for the dialog's drag. */
export function moveRibbonEntry(
  list: readonly RibbonEntry[],
  from: number,
  to: number
): RibbonEntry[] {
  const next = [...list];
  const [entry] = next.splice(from, 1);
  if (entry) next.splice(to, 0, entry);
  return next;
}

let cached: { raw: unknown; kinds: RibbonKind[] } | null = null;

/**
 * The order every card draws with, read from the settings snapshot.
 *
 * The raw value is compared by identity: the settings map replaces it on a
 * reload, so a list of forty cards parses one value once, not forty times.
 */
export function currentRibbonKinds(): RibbonKind[] {
  const raw = pluginSettingsSnapshot()?.cardRibbon;
  if (cached && cached.raw === raw) return cached.kinds;
  const kinds = enabledRibbonKinds(raw);
  cached = { raw, kinds };
  return kinds;
}
