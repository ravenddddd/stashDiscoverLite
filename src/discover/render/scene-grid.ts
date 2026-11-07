/**
 * The scene cards and the grid they live in.
 *
 * The card itself is the main bundle's DOM builder (`ui/scene-dom.ts`); this
 * module decorates what it returns — the "days until release" badge, the
 * "features a library performer" badge and the unread border — and decides
 * between grid and list mode.
 */
import { localDateStr } from "@/lib/dates";
import { t } from "@/lib/i18n";
import { emitUnread, readIs, readMark } from "../stores";
import { pageActions } from "../context";
import { isPreviewScene, notifyPreviewScenes, pageState } from "../state";
import { daysUntilText, el } from "../ui/dom";

export interface SceneItem {
  endpoint: string;
  scene: {
    id: string | number;
    release_date?: string | null;
    [key: string]: unknown;
  };
  hasLocalPerformer?: boolean;
  [key: string]: unknown;
}

export interface LocalPerformerMaps {
  [endpoint: string]: {
    [stashId: string]: { id: string; name: string; image_path?: string | null };
  };
}

/** The library performers behind the current latest dataset, by source. */
export function localPerfMaps(): LocalPerformerMaps {
  const latest = pageState.d.latest as
    | {
        linked?: Array<{
          stashId: string;
          localId: string;
          name: string;
          image: string | null;
        }>;
        source?: { endpoint: string };
      }
    | undefined;
  const maps: LocalPerformerMaps = {};
  if (latest?.linked && latest.source) {
    const byStash: LocalPerformerMaps[string] = {};
    for (const performer of latest.linked) {
      byStash[String(performer.stashId).toLowerCase()] = {
        id: performer.localId,
        name: performer.name,
        image_path: performer.image,
      };
    }
    maps[String(latest.source.endpoint).toLowerCase()] = byStash;
  }
  return maps;
}

/** The card context: the page reads one source, so the box badge stays off. */
export function cardCtx() {
  return { zoom: 0, queryBoxes: [], localPerformerMaps: localPerfMaps() };
}

export interface DecorateOptions {
  /** Show the countdown badge instead of the preview pill. */
  days?: boolean;
  /** Mark scenes whose performer is in the library. */
  inlib?: boolean;
  /** Track the unread border and clear it on open. */
  unread?: boolean;
}

/**
 * Decorates a card the main bundle built.
 *
 * Badges hang off `.thumbnail-section`, not the preview: the community "NSFW
 * blur" plugin blurs the preview subtree and would blur the text too.
 */
export function decorateCard(
  card: HTMLElement,
  item: SceneItem,
  options: DecorateOptions = {}
): HTMLElement {
  const scene = item.scene || {};
  const badgeHost =
    card.querySelector(".thumbnail-section") ??
    card.querySelector(".scene-card-preview");
  if (badgeHost) {
    let badgeBox = badgeHost.querySelector(".sdr-badges");
    if (!badgeBox) {
      badgeBox = el("div", "sdr-badges");
      const moved = badgeHost.querySelectorAll(
        ".sdr-overlay-box, .sdr-overlay-preview"
      );
      for (const node of moved) badgeBox.appendChild(node);
      badgeHost.appendChild(badgeBox);
    }
    if (options.days) {
      badgeBox.querySelector(".sdr-overlay-preview")?.remove();
      if (scene.release_date && scene.release_date > localDateStr(new Date())) {
        badgeBox.appendChild(
          el("span", "sdr-overlay-days", daysUntilText(scene.release_date))
        );
      }
    }
    // The badge means "this scene features a performer you have", not "this
    // scene is in your library" — the old wording was read as the latter.
    if (options.inlib && item.hasLocalPerformer) {
      const badge = el("span", "sdr-overlay-inlib", t("dp.card.known"));
      badge.title = t("dp.card.knownTitle");
      badgeBox.appendChild(badge);
    }
  }
  if (options.unread) {
    // The border only appears when the scene counts as unread; opening it
    // always marks it read.
    if (
      !readIs(item.endpoint, scene.id) &&
      (notifyPreviewScenes() || !isPreviewScene(scene))
    ) {
      card.classList.add("sdr-card-new");
    }
    card.addEventListener("click", () => {
      readMark(item.endpoint, scene.id);
      card.classList.remove("sdr-card-new");
      emitUnread();
      // The follow view's group header carries a count that is not on the card,
      // so it rebuilds; a drill page would lose its scroll position, so there
      // only the border comes off.
      if (pageState.view === "follow") pageActions().render();
    });
  }
  return card;
}

/**
 * The unread marker in list mode: a row cannot show the card's border, so it
 * gets a class instead. Marking read is attached to the cover link — that is
 * what opens the modal; clicking the row or the title link does not count.
 */
export function decorateUnreadRows(tbl: HTMLElement, items: SceneItem[]): void {
  const rows = tbl.querySelectorAll("tbody tr");
  for (let i = 0; i < items.length && i < rows.length; i++) {
    const row = rows[i] as HTMLElement;
    const item = items[i]!;
    const scene = item.scene;
    if (!scene) continue;
    if (readIs(item.endpoint, scene.id)) continue;
    if (!notifyPreviewScenes() && isPreviewScene(scene)) continue;
    row.classList.add("sdr-row-new");
    const coverLink = row.querySelector("td.cover_image-data a");
    if (!coverLink) continue;
    coverLink.addEventListener("click", () => {
      if (!row.classList.contains("sdr-row-new")) return;
      readMark(item.endpoint, scene.id);
      row.classList.remove("sdr-row-new");
      emitUnread();
      // No repaint here: the top counts are rewritten in place instead.
      pageActions().paintFollowCounts();
    });
  }
}

export interface GridOptions extends DecorateOptions {
  /** List mode is only honoured where the view allows it. */
  allowList?: boolean;
}

type CardBuilder = (
  item: SceneItem,
  index: number,
  ctx: unknown
) => HTMLElement;
type TableBuilder = (items: SceneItem[], ctx: unknown) => HTMLElement;

/** The main bundle's DOM builders, read off the bridge once. */
function builders(): { card: CardBuilder; table: TableBuilder } {
  const bridge = (
    window as Window & {
      SDR?: { buildSceneCard: CardBuilder; buildSceneTable: TableBuilder };
    }
  ).SDR;
  if (!bridge) throw new Error("the main bundle is not loaded");
  return { card: bridge.buildSceneCard, table: bridge.buildSceneTable };
}

export function sceneGrid(
  items: SceneItem[],
  options: GridOptions = {}
): HTMLElement {
  const { card: buildCard, table: buildTable } = builders();
  if (pageState.mode === "list" && options.allowList) {
    const table = buildTable(items, cardCtx());
    // Selection finds items through this marker: a table row has no dataset.
    const rows = table.querySelectorAll("tbody tr");
    for (let i = 0; i < rows.length && i < items.length; i++) {
      (rows[i] as HTMLElement & { __sdrItem?: SceneItem }).__sdrItem = items[i];
    }
    if (options.unread) decorateUnreadRows(table, items);
    return table;
  }
  const grid = el("div", "sdr-card-grid");
  grid.setAttribute("data-zoom", "0");
  const ctx = cardCtx();
  items.forEach((item, index) => {
    const card = decorateCard(buildCard(item, index, ctx), item, options);
    (card as HTMLElement & { __sdrItem?: SceneItem }).__sdrItem = item;
    grid.appendChild(card);
  });
  return grid;
}
