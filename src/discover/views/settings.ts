/**
 * The Discover page's settings: the ignore entry, the source, the lookback
 * window, the notification switches, the card badges, the display limits and
 * the overview module order. Every change applies immediately and is stored in
 * the page's preferences.
 */
import { brandNameWith, ignoreStore, storeNotify } from "../bridge";
import { t } from "@/lib/i18n";
import { pageActions } from "../context";
import {
  capPerActor,
  capPerStudio,
  DP_LOOKBACK_DEFAULT,
  dpPrefs,
  dpRecentDays,
  dpSetPrefs,
  LS_PREFIX,
  notifyPreviewScenes,
  pageState as state,
} from "../state";

import { emitUnread, storePrefsReset } from "../stores";
import { type BoxLike, resolveSource } from "../data/source";
import { el } from "../ui/dom";
import { dpBadgePos, dpDurBadge, dpStudioBadge } from "../ui/badges";
import { importButton as makeImportButton } from "./follow";
import {
  MODULE_DEFS,
  mergeTrendPreview,
  pairAdjacentOrder,
  moduleOrder,
  moduleShown,
  moveModule,
  moveModulePair,
  overviewRows,
} from "./overview";

/** The part of the ignore store the settings card reads. */
interface IgnoreCounter {
  count(): { scenes: number; performers: number };
}

/** The latest dataset as the source select reads it. */
interface LatestSource {
  source?: { endpoint?: string; name?: string };
}

// ── Settings view (§3.7: every change applies immediately, stored in
// localStorage) ───────────────────────────────────────────────────────
// A switch on the right (2026-10-26: a checkbox looked wrong).
type SwitchToggle = (
  checked: boolean,
  onChange: (on: boolean) => void,
  ariaLabel?: string
) => HTMLElement;

const switchToggle: SwitchToggle = (checked, onChange, ariaLabel) => {
  const lab = el("label", "sdr-dp-switch");
  const inp = document.createElement("input");
  inp.type = "checkbox";
  inp.checked = !!checked;
  if (ariaLabel) inp.setAttribute("aria-label", ariaLabel);
  inp.addEventListener("change", () => {
    onChange(inp.checked);
  });
  lab.appendChild(inp);
  lab.appendChild(el("span", "sdr-dp-switch-track"));
  return lab;
};

// An inline warning when a settings write fails (quota full → the change
// is lost on the next refresh).
function settingsWarn(wrap: HTMLElement | null, text: string): void {
  if (!wrap) return;
  const old = wrap.querySelector(".sdr-dp-setwarn");
  if (old) old.remove();
  const box = document.createElement("div");
  box.className = "sdr-dp-setwarn";
  box.textContent = text;
  wrap.insertBefore(box, wrap.firstChild);
}

export function renderSettings(c: HTMLElement): void {
  const prefs = dpPrefs();
  const wrap = el("div", "sdr-dp-settings");

  // The ignored card leads (§7): count on the left, the manager entry on
  // the right. It comes first because it is what this change most wants
  // found — the forum asked for "ignore" to have somewhere to undo it.
  const ignCnt = (ignoreStore() as unknown as IgnoreCounter).count();
  const ignBox = el("div", "sdr-dp-set-box sdr-dp-set-ign");
  const ignRow = el("div", "sdr-dp-setrow");
  ignRow.appendChild(
    el(
      "span",
      "sdr-dp-setname",
      t("dp.settings.ignoredCount", {
        scenes: ignCnt.scenes,
        performers: ignCnt.performers,
      })
    )
  );
  // The three entry buttons are solid (2026-10-30): the settings screen is
  // all "a control inside a bordered card", and ghost buttons (transparent,
  // thin border) read as placeholders that never finished loading; the
  // selects are solid, which shows up more next to them.
  const ignBtn = el<HTMLButtonElement>(
    "button",
    "sdr-dp-btn solid sdr-dp-setbtn",
    t("dp.settings.manageIgnored")
  );
  ignBtn.type = "button";
  ignBtn.addEventListener("click", () => {
    pageActions().switchView("ignored");
  });
  ignRow.appendChild(ignBtn);
  ignBox.appendChild(ignRow);
  wrap.appendChild(ignBox);

  // ── General ─────────────────────────────────────────────────────────────
  wrap.appendChild(el("h3", "sdr-dp-set-h", t("dp.settings.general")));
  const secG = el("div", "sdr-dp-set-box");

  // The source (§4.5: the same stored value as the toolbar select; shown
  // even with a single source).
  const rowS = el("div", "sdr-dp-setrow");
  rowS.appendChild(el("span", "sdr-dp-setname", t("dp.settings.source")));
  const srcSel = document.createElement("select");
  srcSel.className = "sdr-dp-setsel";
  (state.boxes as BoxLike[]).forEach((b) => {
    const op = document.createElement("option");
    // The value is the endpoint: a box's name is user-supplied and may
    // repeat (Stash's default name for a new box is "StashDB"), and a
    // same-named select would always land on the first entry — which is
    // the forum report "switching the source never switches back".
    op.value = b.endpoint;
    op.textContent = brandNameWith(b.endpoint, b.name);
    srcSel.appendChild(op);
  });
  const dNow = state.d.latest as LatestSource | null;
  // Echo the choice: with data ready use the actual source; while it is
  // not (reloading or failed after a switch) show the stored choice
  // instead of jumping back to the first option.
  if (dNow && dNow.source)
    srcSel.value = dNow.source.endpoint || dNow.source.name || "";
  else if (prefs.source) {
    // Older versions stored the box name; resolve it to an endpoint here.
    const chosen = resolveSource(state.boxes as BoxLike[], null);
    srcSel.value = (chosen && chosen.endpoint) || String(prefs.source || "");
  }
  srcSel.addEventListener("change", () => {
    if (!dpSetPrefs({ source: srcSel.value })) {
      settingsWarn(wrap, t("dp.settings.saveFailed"));
    }
    state.d = {};
    state.err = {};
    state.fetchedAt = 0;
    state.page = 1;
    // The badge counts per source; recompute right after switching.
    pageActions().pollFollows(true);
    pageActions().ensureViewData();
    pageActions().render();
  });
  rowS.appendChild(srcSel);
  secG.appendChild(rowS);

  // Lookback window (Discover page only; 2026-10-26: short for the
  // overview, long for the performer tab).
  const rowW = el("div", "sdr-dp-setrow");
  rowW.appendChild(el("span", "sdr-dp-setname", t("dp.settings.lookback")));
  const inpW = document.createElement("input");
  inpW.type = "number";
  inpW.min = "0";
  inpW.max = "3650";
  inpW.step = "1";
  inpW.className = "sdr-dp-setsel num";
  inpW.value = String(dpRecentDays());
  inpW.addEventListener("change", () => {
    let v = parseInt(inpW.value, 10);
    if (Number.isNaN(v) || v < 0) v = DP_LOOKBACK_DEFAULT;
    if (v > 3650) v = 3650;
    inpW.value = String(v);
    dpSetPrefs({ recentDays: v });
    state.d = {};
    state.err = {};
    state.fetchedAt = 0;
    state.page = 1;
    pageActions().pollFollows(true);
    pageActions().ensureViewData();
    pageActions().render();
  });
  rowW.appendChild(inpW);
  secG.appendChild(rowW);
  secG.appendChild(el("div", "sdr-dp-sethint", t("dp.settings.lookbackHint")));
  // The notification switch (its own key, SDR:dp:notify, read by the main
  // bundle's poll and the nav badge; §6.4). A switch on the right
  // (2026-10-26: a checkbox looked wrong).
  const notifyLabel = t("dp.settings.notify");
  const rowN = el("div", "sdr-dp-setrow");
  rowN.appendChild(el("span", "sdr-dp-setname", notifyLabel));
  let notifyOn = true;
  try {
    notifyOn = localStorage.getItem("SDR:dp:notify") !== "0";
  } catch (_) {}
  const swN = switchToggle(
    notifyOn,
    (on) => {
      try {
        localStorage.setItem("SDR:dp:notify", on ? "1" : "0");
      } catch (_) {}
      storeNotify(on ? "1" : "0");
      try {
        window.dispatchEvent(new CustomEvent("sdr:notify-changed"));
      } catch (_) {}
    },
    notifyLabel
  );
  rowN.appendChild(swN);
  secG.appendChild(rowN);

  // Whether previews count toward alerts (semantics flipped 2026-10-27,
  // off by default): off means previews do not count as unread, do not
  // enter the nav badge, do not get the red border and do not take a slot
  // in "performers with new releases"; opening a performer still shows
  // them. Independent of the master switch above; neither overrides the
  // other.
  const prevLabel = t("dp.settings.preview");
  const rowP = el("div", "sdr-dp-setrow");
  rowP.appendChild(el("span", "sdr-dp-setname", prevLabel));
  rowP.appendChild(
    switchToggle(
      notifyPreviewScenes(),
      (on) => {
        dpSetPrefs({ notifyPreviewScenes: !!on });
        emitUnread();
        pageActions().pollFollows(true); // the badge recomputes at once
        pageActions().render();
      },
      prevLabel
    )
  );
  secG.appendChild(rowP);
  secG.appendChild(el("div", "sdr-dp-sethint", t("dp.settings.previewHint")));

  // Import from favorites (§6.2; the P5 factory is reused).
  const rowI = el("div", "sdr-dp-setrow");
  rowI.appendChild(makeImportButton());
  secG.appendChild(rowI);
  wrap.appendChild(secG);

  // ── Scene card badges (2026-10-28) ─────────────────────────────────────
  // All three only toggle CSS attributes, so a change applies immediately;
  // no need to rebuild cards (that would interrupt the modal and the
  // scroll position).
  wrap.appendChild(el("h3", "sdr-dp-set-h", t("dp.settings.badges")));
  const secB = el("div", "sdr-dp-set-box");

  // Studio name (native .studio-overlay): hidden / top right (default) /
  // top left. "Top left" and "default badge position = top left" are
  // mutually exclusive — a corner holds one group, so choosing one moves
  // the other (see the setStudio / setPos linkage below).
  const rowB1 = el("div", "sdr-dp-setrow");
  rowB1.appendChild(el("span", "sdr-dp-setname", t("dp.settings.studioBadge")));
  const selStudio = document.createElement("select");
  selStudio.className = "sdr-dp-setsel";
  (
    [
      ["none", t("dp.settings.hidden")],
      ["tr", t("dp.settings.topRight")],
      ["tl", t("dp.settings.topLeft")],
    ] as Array<[string, string]>
  ).forEach((o) => {
    const op = document.createElement("option");
    op.value = o[0];
    op.textContent = o[1];
    selStudio.appendChild(op);
  });
  selStudio.value = dpStudioBadge();
  const setStudio = (v: string) => {
    dpSetPrefs({ studioBadge: v });
    // The studio took the top left → the custom badge moves to the bottom left.
    if (v === "tl") dpSetPrefs({ badgePos: "bl" });
    syncBadgeSelects();
    pageActions().applyBadgePrefs();
  };
  selStudio.addEventListener("change", () => {
    setStudio(selStudio.value);
  });
  rowB1.appendChild(selStudio);
  secB.appendChild(rowB1);

  // Duration at the bottom right (native .scene-specs-overlay): the text
  // form is the current white-on-shadow.
  const durLabel = t("dp.settings.durationBadge");
  const rowB2 = el("div", "sdr-dp-setrow");
  rowB2.appendChild(el("span", "sdr-dp-setname", durLabel));
  const selDur = document.createElement("select");
  selDur.className = "sdr-dp-setsel";
  (
    [
      ["none", t("dp.settings.hidden")],
      ["text", t("dp.settings.text")],
      ["badge", t("dp.settings.pill")],
    ] as Array<[string, string]>
  ).forEach((o) => {
    const op = document.createElement("option");
    op.value = o[0];
    op.textContent = o[1];
    selDur.appendChild(op);
  });
  selDur.value = dpDurBadge();
  selDur.addEventListener("change", () => {
    dpSetPrefs({ durBadge: selDur.value });
    pageActions().applyBadgePrefs();
  });
  rowB2.appendChild(selDur);
  secB.appendChild(rowB2);

  // Which side the custom badge (preview / days until release / library
  // performer) sits on.
  const posLabel = t("dp.settings.badgePos");
  const rowB3 = el("div", "sdr-dp-setrow");
  rowB3.appendChild(el("span", "sdr-dp-setname", posLabel));
  const selPos = document.createElement("select");
  selPos.className = "sdr-dp-setsel";
  (
    [
      ["tl", t("dp.settings.topLeft")],
      ["bl", t("dp.settings.bottomLeft")],
    ] as Array<[string, string]>
  ).forEach((o) => {
    const op = document.createElement("option");
    op.value = o[0];
    op.textContent = o[1];
    selPos.appendChild(op);
  });
  selPos.value = dpBadgePos();
  selPos.addEventListener("change", () => {
    dpSetPrefs({ badgePos: selPos.value });
    // The custom badge wants the top left → the studio badge (if it is
    // there too) moves to the top right.
    if (selPos.value === "tl" && dpStudioBadge() === "tl")
      dpSetPrefs({ studioBadge: "tr" });
    syncBadgeSelects();
    pageActions().applyBadgePrefs();
  });
  rowB3.appendChild(selPos);
  secB.appendChild(rowB3);
  // The linkage changes the other select's value; pull both back to the
  // stored preference (silently).
  function syncBadgeSelects() {
    selStudio.value = dpStudioBadge();
    selPos.value = dpBadgePos();
  }

  secB.appendChild(el("div", "sdr-dp-sethint", t("dp.settings.badgesHint")));
  wrap.appendChild(secB);

  // ── Display limits (in the flat lists: per performer / per studio) — 2026-10-25 ──
  wrap.appendChild(el("h3", "sdr-dp-set-h", t("dp.settings.limits")));
  const secC = el("div", "sdr-dp-set-box");
  (
    [
      ["capPerActor", t("dp.settings.capPerActor"), capPerActor()],
      ["capPerStudio", t("dp.settings.capPerStudio"), capPerStudio()],
    ] as Array<[string, string, number]>
  ).forEach((def) => {
    const row = el("div", "sdr-dp-setrow");
    row.appendChild(el("span", "sdr-dp-setname", def[1]));
    const sel = document.createElement("select");
    sel.className = "sdr-dp-setsel";
    for (var i = 1; i <= 10; i++) {
      const op = document.createElement("option");
      op.value = String(i);
      op.textContent = String(i);
      sel.appendChild(op);
    }
    sel.value = String(def[2]);
    sel.addEventListener("change", () => {
      const patch: Record<string, unknown> = {};
      patch[def[0]] = parseInt(sel.value, 10);
      dpSetPrefs(patch);
      // The cap applies while the pipeline runs → clear the results and
      // recompute from the cached scenes.
      state.d.latest = null;
      state.d.studios = null;
      state.err.latest = null;
      state.err.studios = null;
      pageActions().ensureData(["latest", "studios"]);
      pageActions().render();
    });
    row.appendChild(sel);
    secC.appendChild(row);
  });
  wrap.appendChild(secC);

  // ── Overview modules (switch / 1-3 rows / move up and down) ──
  wrap.appendChild(el("h3", "sdr-dp-set-h", t("dp.settings.modules")));
  const secM = el("div", "sdr-dp-set-box");
  const order = moduleOrder();
  const curRows = overviewRows();
  // The side-by-side switch (2026-10-26): on by default, and only affects
  // the overview when Trending and Upcoming are adjacent. A switch on the
  // right (2026-10-26: a checkbox looked wrong).
  const mergeLabel = t("dp.settings.merge");
  const rowJ = el("div", "sdr-dp-setrow");
  rowJ.appendChild(el("span", "sdr-dp-setname", mergeLabel));
  const swJ = switchToggle(
    mergeTrendPreview(),
    (on) => {
      const patch: Record<string, unknown> = { mergeTrendPreview: on };
      if (on) {
        // Merged, the two share the order and the row count: they are
        // adjacent, so rows align to Trending (2026-10-26).
        patch.order = pairAdjacentOrder("trending", "preview");
        const rw = (dpPrefs().rows || {}) as Record<string, number>;
        rw.trending = curRows.trending ?? 1;
        rw.preview = curRows.trending ?? 1;
        patch.rows = rw;
      }
      dpSetPrefs(patch);
      pageActions().render();
    },
    mergeLabel
  );
  rowJ.appendChild(swJ);
  secM.appendChild(rowJ);
  const merged = mergeTrendPreview();
  MODULE_DEFS.forEach((m) => {
    // With merging on, "Upcoming" joins the "Trending" row and shares its
    // switch, rows and order.
    if (merged && m.id === "preview") return;
    const isPair = merged && m.id === "trending";
    const row = el("div", "sdr-dp-setrow");
    const lab = el("label", "sdr-dp-settoggle");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = isPair
      ? moduleShown("trending") && moduleShown("preview")
      : moduleShown(m.id);
    cb.addEventListener("change", () => {
      const mods = (dpPrefs().modules || {}) as Record<string, boolean>;
      if (isPair) {
        mods.trending = cb.checked;
        mods.preview = cb.checked;
      } else {
        mods[m.id] = cb.checked;
      }
      dpSetPrefs({ modules: mods });
      pageActions().render();
    });
    lab.appendChild(cb);
    lab.appendChild(
      el("span", null, isPair ? t("dp.settings.merged") : t(m.label))
    );
    row.appendChild(lab);

    const ctl = el("div", "sdr-dp-setctl");
    ctl.appendChild(el("span", "sdr-dp-tool-label", t("dp.settings.rows")));
    const rs = document.createElement("select");
    rs.className = "sdr-dp-setsel";
    [1, 2, 3].forEach((n) => {
      const op = document.createElement("option");
      op.value = String(n);
      op.textContent = String(n);
      rs.appendChild(op);
    });
    rs.value = String(isPair ? curRows.trending : curRows[m.id] || 1);
    rs.addEventListener("change", () => {
      const rw = (dpPrefs().rows || {}) as Record<string, number>;
      const n = parseInt(rs.value, 10);
      if (isPair) {
        rw.trending = n;
        rw.preview = n;
      } else {
        rw[m.id] = n;
      }
      dpSetPrefs({ rows: rw });
      pageActions().render();
    });
    ctl.appendChild(rs);

    const up = el<HTMLButtonElement>("button", "sdr-dp-btn ghost sm", "↑");
    const dn = el<HTMLButtonElement>("button", "sdr-dp-btn ghost sm", "↓");
    up.type = "button";
    dn.type = "button";
    up.title = t("dp.settings.moveUp");
    dn.title = t("dp.settings.moveDown");
    if (isPair) {
      const lo = Math.min(order.indexOf("trending"), order.indexOf("preview"));
      const hi = Math.max(order.indexOf("trending"), order.indexOf("preview"));
      up.disabled = lo <= 0;
      dn.disabled = hi < 0 || hi >= order.length - 1;
      up.addEventListener("click", () => {
        moveModulePair("trending", "preview", -1);
      });
      dn.addEventListener("click", () => {
        moveModulePair("trending", "preview", 1);
      });
    } else {
      const idx = order.indexOf(m.id);
      up.disabled = idx <= 0;
      dn.disabled = idx < 0 || idx >= order.length - 1;
      up.addEventListener("click", () => {
        moveModule(m.id, -1);
      });
      dn.addEventListener("click", () => {
        moveModule(m.id, 1);
      });
    }
    ctl.appendChild(up);
    ctl.appendChild(dn);
    row.appendChild(ctl);
    secM.appendChild(row);
  });
  wrap.appendChild(secM);

  // Reset to defaults (clears prefs: order/modules/rows/source/perPage/
  // sort/mode all return to default; notify is its own key, so the user's
  // choice stays).
  const reset = el<HTMLButtonElement>(
    "button",
    "sdr-dp-btn ghost sm sdr-dp-reset",
    t("dp.settings.reset")
  );
  reset.type = "button";
  reset.addEventListener("click", () => {
    try {
      localStorage.removeItem(LS_PREFIX + "prefs");
    } catch (_) {}
    storePrefsReset();
    state.sort = "date-desc";
    state.page = 1;
    state.d = {};
    state.err = {};
    state.fetchedAt = 0;
    if (state.refs.sort) state.refs.sort.value = "date-desc";
    if (state.refs.perPage) state.refs.perPage.value = "24";
    pageActions().ensureViewData();
    pageActions().render();
  });
  wrap.appendChild(reset);

  c.appendChild(wrap);
}
