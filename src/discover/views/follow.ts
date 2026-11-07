/**
 * The follow view: one row per followed performer, expanded on demand.
 *
 * A row's subtitle carries the count and the unread number; opening it shows
 * the performer's newest scenes with the unread border. A performer the reader
 * has also ignored is pulled out into a bar at the top rather than vanishing —
 * a silently missing row reads as a bug.
 */
import { callGQL } from "@/api/stash";
import { t } from "@/lib/i18n";
import { appUrl } from "@/lib/url";
import { pageActions } from "../context";
import { resolveBase } from "../data/datasets";
import { sceneGrid } from "../render/scene-grid";
import { dpPrefs, notifyItems, pageState as state, toNum } from "../state";
import {
  emitUnread,
  FOLLOW_KEY,
  type FollowEntry,
  followList,
  followStore,
  followToggle,
  readMarkAll,
  readIs,
} from "../stores";
import { el, icons as I, itemHaystack, letterAvatar } from "../ui/dom";
import { errText, stateBox } from "../ui/status";

interface FollowItem {
  endpoint: string;
  scene: {
    id: string | number;
    release_date?: string | null;
    title?: string | null;
    code?: string | null;
    details?: string | null;
    studio?: { name?: string | null } | null;
    performers?: Array<{
      performer?: { name?: string | null } | null;
    } | null> | null;
    tags?: Array<{ name?: string | null } | null> | null;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

interface FollowGroup {
  performer: { stashId: string; name?: string; image?: string };
  items: FollowItem[];
}

/** Matches a group against the search box: the name, or any of its scenes. */
function matchesQuery(query: string, entry: FollowEntry, group?: FollowGroup) {
  if (
    String(entry.name || "")
      .toLowerCase()
      .includes(query)
  )
    return true;
  return !!group?.items.some((item) => itemHaystack(item).includes(query));
}

export function renderFollow(content: HTMLElement): void {
  const latest = state.d.latest as
    | {
        source: { endpoint: string };
        actorsWithNew?: FollowGroup[];
      }
    | undefined;
  const allFollow = followList();
  if (!latest) {
    const error = state.err.latest;
    content.appendChild(
      error
        ? stateBox("error", errText(error), () =>
            pageActions().ensureData(["latest"])
          )
        : stateBox("loading")
    );
    return;
  }

  // One source at a time: a performer linked to another source is not shown as
  // "no new releases here" — switching the source brings them back.
  const sourceEndpoint = String(latest.source.endpoint).toLowerCase();
  let followed = allFollow.filter(
    (entry) => String(entry.endpoint || "").toLowerCase() === sourceEndpoint
  );

  // Following a performer and then ignoring them must not silence the row.
  const ignoredPerformers = pageActions().ignoredPerformers();
  const ignored: FollowEntry[] = [];
  if (Object.keys(ignoredPerformers).length) {
    const prefix = `${sourceEndpoint}:`;
    followed = followed.filter((entry) => {
      if (ignoredPerformers[prefix + String(entry.stashId).toLowerCase()]) {
        ignored.push(entry);
        return false;
      }
      return true;
    });
  }
  if (ignored.length) {
    const bar = el("div", "sdr-dp-ignbar");
    bar.appendChild(
      el(
        "span",
        "sdr-dp-ignbar-text",
        t(
          ignored.length > 1 ? "dp.follow.ignoredMany" : "dp.follow.ignoredOne",
          { n: ignored.length }
        )
      )
    );
    const manage = el(
      "button",
      "sdr-dp-btn ghost sm",
      t("dp.follow.manage")
    ) as HTMLButtonElement;
    manage.type = "button";
    manage.addEventListener("click", () => pageActions().switchView("ignored"));
    bar.appendChild(manage);
    content.appendChild(bar);
  }

  if (!followed.length) {
    const empty = stateBox(
      "empty",
      ignored.length
        ? t("dp.follow.emptyAllIgnored")
        : allFollow.length
          ? t("dp.follow.emptyOtherSource")
          : t("dp.follow.emptyNone")
    );
    empty.appendChild(importButton());
    content.appendChild(empty);
    return;
  }

  const groups = latest.actorsWithNew || [];
  const byStash: Record<string, FollowGroup | undefined> = {};
  for (const group of groups) byStash[String(group.performer.stashId)] = group;

  // The search box filters by performer name, or by any scene in the group.
  const query = state.search.trim().toLowerCase();
  if (query) {
    followed = followed.filter((entry) =>
      matchesQuery(query, entry, byStash[String(entry.stashId)])
    );
    if (!followed.length) {
      content.appendChild(stateBox("empty", t("dp.follow.emptySearch")));
      return;
    }
  }

  /** Unread first, then read, then nothing new; by name within a tier. */
  function tier(group: FollowGroup | undefined): number {
    if (!group) return 2;
    const items = notifyItems(group);
    if (!items.length) return 2;
    return items.some((item) => !readIs(item.endpoint, item.scene.id)) ? 0 : 1;
  }
  followed = followed.slice().sort((a, b) => {
    const tierA = tier(byStash[String(a.stashId)]);
    const tierB = tier(byStash[String(b.stashId)]);
    if (tierA !== tierB) return tierA - tierB;
    return String(a.name || "").localeCompare(String(b.name || ""), "ja", {
      numeric: true,
    });
  });

  const allPairs: Array<[string, string | number]> = [];
  let unreadTotal = 0;
  for (const entry of followed) {
    const group = byStash[String(entry.stashId)];
    if (!group) continue;
    for (const item of notifyItems(group)) {
      allPairs.push([item.endpoint, item.scene.id]);
      if (!readIs(item.endpoint, item.scene.id)) unreadTotal++;
    }
  }

  const bar = el("div", "sdr-dp-followbar");
  bar.appendChild(
    el(
      "span",
      "sdr-dp-pcount",
      t("dp.follow.counts", { followed: followed.length, unread: unreadTotal })
    )
  );
  // The action group sits on the right; "mark all read" appears left of the
  // import button once there is anything to mark.
  const actions = el("div", "sdr-dp-followbar-acts");
  if (unreadTotal > 0) {
    const all = el(
      "button",
      "sdr-dp-btn primary",
      `${I.check}<span>${t("dp.follow.markAllRead")}</span>`
    ) as HTMLButtonElement;
    all.type = "button";
    all.addEventListener("click", () => {
      readMarkAll(allPairs);
      emitUnread();
      pageActions().render();
    });
    actions.appendChild(all);
  }
  actions.appendChild(importButton());
  bar.appendChild(actions);
  content.appendChild(bar);

  for (const entry of followed) {
    content.appendChild(
      renderRow(entry, byStash[String(entry.stashId)], query)
    );
  }
  pageActions().layoutCards();
}

function renderRow(
  entry: FollowEntry,
  group: FollowGroup | undefined,
  query: string
): HTMLElement {
  const stashId = String(entry.stashId);
  const row = el("div", "sdr-dp-fgrp");
  // `paintFollowCounts` maps DOM groups back to data through this attribute.
  row.setAttribute("data-stash-id", stashId);

  const head = el("div", "sdr-dp-fgrp-head");
  const image = document.createElement("img");
  image.loading = "lazy";
  image.alt = entry.name || "";
  image.src = entry.image || group?.performer.image || letterAvatar(entry.name);
  image.onerror = () => {
    image.src = letterAvatar(entry.name);
  };
  head.appendChild(image);

  const info = el("div", "sdr-dp-fgrp-info");
  info.appendChild(
    el("div", "sdr-dp-mini-name", entry.name || t("dp.overview.unknown"))
  );
  let unread = 0;
  if (group) {
    for (const item of notifyItems(group)) {
      if (!readIs(item.endpoint, item.scene.id)) unread++;
    }
  }
  const sub = el("div", "sdr-dp-mini-sub");
  const previewOnly = !!(group?.items.length && !notifyItems(group).length);
  sub.textContent = !group
    ? t("dp.follow.noNew")
    : previewOnly
      ? t("dp.follow.previewOnly", { n: group.items.length })
      : unread
        ? t("dp.follow.newUnread", { n: group.items.length, u: unread })
        : t("dp.follow.newAllRead", { n: group.items.length });
  if (group && unread) sub.classList.add("has-unread");
  info.appendChild(sub);
  head.appendChild(info);

  const right = el("div", "sdr-dp-fgrp-acts");
  const isOpen = !!group && state.followOpenKey === stashId;
  const toggle = () => {
    if (!group) return;
    state.followOpenKey = isOpen ? null : stashId;
    pageActions().render();
  };
  // A chevron glyph is too thin at 13px and renders differently per platform,
  // so the arrow is an SVG and its rotation is the transition.
  if (group) {
    const caret = el(
      "button",
      `sdr-dp-fgrp-caret${isOpen ? " open" : ""}`,
      ""
    ) as HTMLButtonElement;
    caret.type = "button";
    caret.title = t("dp.follow.expand");
    caret.innerHTML =
      '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" ' +
      'stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M4 6l4 4 4-4"/></svg>';
    caret.addEventListener("click", (event) => {
      event.stopPropagation();
      toggle();
    });
    right.appendChild(caret);
  }
  const details = el(
    "button",
    "sdr-dp-btn tonal",
    t("dp.follow.details")
  ) as HTMLButtonElement;
  details.type = "button";
  details.addEventListener("click", (event) => {
    event.stopPropagation();
    if (group) pageActions().openPerfFilter(group);
    else if (entry.localId) {
      window.location.assign(appUrl(`/performers/${entry.localId}`));
    }
  });
  right.appendChild(details);

  // Unfollow is a red tonal icon-only button: the old heart read as "favourite",
  // and adding the word made the English button twice as wide as the Chinese.
  const unfollow = el(
    "button",
    "sdr-dp-btn tonal danger icon-only",
    I.heartOff
  ) as HTMLButtonElement;
  unfollow.type = "button";
  unfollow.title = t("dp.follow.unfollow");
  unfollow.setAttribute("aria-label", unfollow.title);
  unfollow.addEventListener("click", (event) => {
    event.stopPropagation();
    followToggle(entry);
    emitUnread();
    pageActions().render();
  });
  right.appendChild(unfollow);
  head.appendChild(right);

  if (group) {
    head.classList.add("is-toggle");
    head.addEventListener("click", toggle);
  }
  row.appendChild(head);

  // The body is an accordion: one row open at a time, all closed by default.
  if (group && isOpen) {
    const body = el("div", "sdr-dp-fgrp-body");
    // The group's own pager would duplicate the page number with the view's, so
    // the body shows the first page's worth and "Details" opens the full list.
    const items = query
      ? group.items.filter((item) => itemHaystack(item).includes(query))
      : group.items;
    const limit = toNum(dpPrefs().perPage, 24);
    body.appendChild(
      sceneGrid(items.slice(0, limit), { unread: true, allowList: true })
    );
    row.appendChild(body);
  }
  return row;
}

/** The import Favorites action: library favourites linked to this source. */
export function importFavorites(): Promise<{
  imported: number;
  skipped: number;
  noId: number;
}> {
  return resolveBase().then((base) => {
    const sourceEndpoint = String(base.source.endpoint).toLowerCase();
    return callGQL<{
      findPerformers?: {
        performers?: Array<{
          id: unknown;
          name?: string;
          image_path?: string | null;
          stash_ids?: Array<{ endpoint?: string; stash_id?: string }>;
        }>;
      };
    }>(
      "query{findPerformers(performer_filter:{filter_favorites:true},filter:{per_page:-1}){performers{id name image_path stash_ids{endpoint stash_id}}}}"
    ).then((data) => {
      const performers = data?.findPerformers?.performers || [];
      const store = followStore();
      let imported = 0;
      let skipped = 0;
      let noId = 0;
      const added: FollowEntry[] = [];
      for (const performer of performers) {
        const links = performer.stash_ids || [];
        const hit = links.find(
          (link) =>
            link.stash_id &&
            String(link.endpoint).toLowerCase() === sourceEndpoint
        );
        if (!hit?.stash_id) {
          noId++;
          continue;
        }
        const stashId = String(hit.stash_id);
        if (store.performers[stashId]) {
          skipped++;
          continue;
        }
        store.performers[stashId] = {
          stashId,
          endpoint: hit.endpoint,
          name: performer.name || "",
          image: performer.image_path || null,
          localId: String(performer.id),
          addedAt: Date.now(),
        };
        added.push(store.performers[stashId] as FollowEntry);
        imported++;
      }
      try {
        localStorage.setItem(FOLLOW_KEY, JSON.stringify(store));
      } catch {
        /* the server mirror below still carries it */
      }
      // The store write is already mirrored per entry elsewhere; this path
      // mirrors the batch directly.
      for (const entry of added) {
        try {
          (
            window as Window & {
              SDR?: { store?: { followSet?(entry: FollowEntry): void } };
            }
          ).SDR?.store?.followSet?.(entry);
        } catch {
          /* localStorage is the fallback */
        }
      }
      return { imported, skipped, noId };
    });
  });
}

/**
 * The import button, shared by the header and the empty state.
 *
 * It reports its own progress: busy, then "imported N" / "already followed" /
 * "failed", and returns to idle after a moment.
 */
export function importButton(): HTMLElement {
  const button = el(
    "button",
    "sdr-dp-btn ghost",
    `${I.heartFill}<span>${t("dp.follow.import")}</span>`
  ) as HTMLButtonElement;
  button.type = "button";
  let busy = false;
  let resetTimer: ReturnType<typeof setTimeout> | undefined;

  const setFace = (className: "ok" | "err" | "busy" | null, label: string) => {
    button.classList.remove("ok", "err", "busy");
    if (className) button.classList.add(className);
    const span = button.querySelector("span");
    if (span) span.textContent = label;
  };
  const idle = () => {
    setFace(null, t("dp.follow.import"));
    button.title = "";
  };

  button.addEventListener("click", () => {
    if (busy) return;
    busy = true;
    button.disabled = true;
    clearTimeout(resetTimer);
    setFace("busy", t("dp.follow.importing"));
    importFavorites()
      .then((result) => {
        busy = false;
        button.disabled = false;
        if (result.imported > 0) {
          // Force the poll so the new follows reach the badge without waiting
          // for the 6h window.
          pageActions().pollFollows(true);
          setFace("ok", t("dp.follow.imported", { n: result.imported }));
          emitUnread();
          resetTimer = setTimeout(() => {
            idle();
            pageActions().render();
          }, 1400);
          return;
        }
        setFace("ok", t("dp.follow.already"));
        button.title = t("dp.follow.alreadyTitle");
        resetTimer = setTimeout(idle, 2000);
      })
      .catch(() => {
        busy = false;
        button.disabled = false;
        setFace("err", t("dp.follow.importFailed"));
        resetTimer = setTimeout(idle, 2200);
      });
  });
  return button;
}
