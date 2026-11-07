/**
 * The ignored records manager.
 *
 * It has no navigation tab of its own: the settings card, the follow view's
 * notice bar and the undo toast all open it. Every row comes from the local
 * snapshot — an ignored scene may have been delisted from the source, so a
 * lookup would fail by design.
 */
import {
  bindOverlayClose,
  guardScrollChain,
  holdBackButton,
  ignoreStore,
  layoutCardGrid,
  localDateStr,
  releaseBackButton,
  toast,
} from "../bridge";
import { t } from "@/lib/i18n";
import { pageActions } from "../context";
import { dpPrefs, dpSetPrefs, pageState as state, toNum } from "../state";
import { el, letterAvatar } from "../ui/dom";
import { type PagerContext, pagerBar } from "../ui/pager";
import { ageFromBirth, genderNode } from "./perf-head";

type IgnoreKind = "scenes" | "performers";

/** One row as the snapshot keeps it; older records carry only some fields. */
interface IgnoreRecord {
  at?: number;
  title?: string;
  code?: string;
  date?: string;
  studio?: string;
  cover?: string;
  p?: string[];
  name?: string;
  image?: string;
  alias_list?: string[];
  country?: string;
  birthdate?: string;
  gender?: string;
}

/** A row after `ignRows` normalises it. */
interface IgnoreRow {
  key: string;
  at: number;
  title?: string;
  code?: string;
  date?: string;
  studio?: string;
  cover?: string;
  p: string[];
  name?: string;
  image?: string;
  alias_list: string[];
  country: string;
  birthdate: string;
  gender: string;
}

interface IgnoreImportResult {
  ok: boolean;
  error?: string;
  added: number;
  skipped: number;
  invalid?: number;
  fileVersion?: number;
}

/** The ignore store's surface, as the manager reads it. */
interface IgnoreManager {
  count(): { scenes: number; performers: number };
  trimmed(): number;
  scenes(): Record<string, IgnoreRecord>;
  performers(): Record<string, IgnoreRecord>;
  remove(kind: IgnoreKind, key: string): { ok: boolean };
  restoreAll(kind: IgnoreKind): { ok: boolean };
  exportJSON(): string;
  importJSON(text: string): IgnoreImportResult;
  backfillPerformers?(limit: number): void;
}

function store(): IgnoreManager {
  return ignoreStore() as unknown as IgnoreManager;
}

function pagerContext(): PagerContext {
  return {
    page: () => state.page,
    setPage: (next) => {
      state.page = next;
    },
    render: () => pageActions().render(),
    refresh: () => pageActions().refresh(),
  };
}

// ═══ Ignored manager (§7 / §7.1) ═══════════════════════════════════
// No tab of its own (it is not in VIEWS): it opens from the settings
// card, the follow view's notice bar and the undo toast. Every row comes
// from the local snapshot — an ignored scene may have been delisted from
// the source, so a lookup would fail by design: the search, the list and
// the detail make no box requests at all.
let _ignTab: IgnoreKind = "scenes";
let _ignQ = "";

// The same normalization the tag merge uses: NFKC (full-width to
// half-width), lower case, separators removed. Stronger than focused's
// normalizedName (NFC plus whitespace), so ＡＩＫＡ and Aika-Honda both match.
function ignNorm(s: unknown): string {
  let t = String(s == null ? "" : s);
  try {
    t = t.normalize("NFKC");
  } catch (_) {}
  return t.toLowerCase().replace(/[\s·、，,。/\-—_・]+/g, "");
}

// The ignore key is "endpoint:stashId", and the endpoint may be a full URL,
// so split from the right. Pure string work, no request: it gives a card with
// nothing else in its snapshot one line of source.
function ignKeyParts(key: unknown): { ep: string; id: string } {
  const k = String(key || "");
  const cut = k.lastIndexOf(":");
  if (cut <= 0) return { ep: k, id: "" };
  return { ep: k.slice(0, cut), id: k.slice(cut + 1) };
}

function ignSourceName(key: unknown): string {
  const e = String(ignKeyParts(key).ep || "").toLowerCase();
  if (e.indexOf("stashdb") !== -1) return "StashDB";
  if (e.indexOf("javstash") !== -1) return "JAVStash";
  if (e.indexOf("pmvstash") !== -1) return "PMVStash";
  return e.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
}

// Flags are images, not emoji (2026-10-30): Windows' Segoe UI Emoji has
// no flag glyphs and turns a regional-indicator pair into two letters
// ("JP"). The performer cards already use flagcdn w40 (sdr-find-flag in
// the main bundle), so this reuses the same source and size; only a
// failed load falls back to the letters, instead of an empty box
// offline.
function flagNode(cc: unknown): HTMLElement | null {
  const c = String(cc || "")
    .trim()
    .toUpperCase();
  if (!/^[A-Z]{2}$/.test(c)) return null;
  const img = document.createElement("img");
  img.className = "sdr-dp-flag";
  img.src = "https://flagcdn.com/w40/" + c.toLowerCase() + ".png";
  img.alt = c;
  img.title = c;
  img.loading = "lazy";
  img.onerror = () => {
    const s = document.createElement("span");
    s.className = "sdr-dp-flag-cc";
    s.textContent = c;
    if (img.parentNode) img.parentNode.replaceChild(s, img);
  };
  return img;
}
// Gender symbols are tinted (2026-10-30): ♀ pink, ♂ blue, trans and
// other purple. Fixed hues rather than the theme accent — under some
// themes the accent turns both into the same blue.
function genderMark(g: unknown): string {
  const s = String(g || "").toUpperCase();
  if (!s) return "";
  if (s.indexOf("FEMALE") !== -1 && s.indexOf("TRANS") === -1) return "♀";
  if (s === "MALE") return "♂";
  if (s.indexOf("TRANSGENDER_FEMALE") !== -1) return "⚧♀";
  if (s.indexOf("TRANSGENDER_MALE") !== -1) return "⚧♂";
  if (s === "NON_BINARY") return "⚧";
  if (s === "INTERSEX") return "⚥";
  return "";
}

function ignRows(kind: IgnoreKind): IgnoreRow[] {
  const bag = kind === "performers" ? store().performers() : store().scenes();
  const rows = Object.keys(bag).map((k) => {
    const r = bag[k] || {};
    return {
      key: k,
      at: r.at || 0,
      title: r.title,
      code: r.code,
      date: r.date,
      studio: r.studio,
      cover: r.cover,
      p: r.p || [],
      name: r.name,
      image: r.image,
      alias_list: r.alias_list || [],
      country: r.country || "",
      birthdate: r.birthdate || "",
      gender: r.gender || "",
    };
  });
  rows.sort((a, b) => (b.at || 0) - (a.at || 0)); // most recently ignored first
  const q = ignNorm(_ignQ);
  if (!q) return rows;
  return rows.filter((r) => {
    const hay =
      kind === "performers"
        ? [r.name].concat(r.alias_list || []).join(" ")
        : [r.title, r.code, r.studio].concat(r.p || []).join(" ");
    return ignNorm(hay).indexOf(q) !== -1;
  });
}

function restoreIgn(kind: IgnoreKind, key: string): boolean {
  const r = store().remove(kind, key);
  if (!r.ok) {
    toast(t("dp.ignored.restoreFailed"), { duration: 6000 });
    return false;
  }
  try {
    window.dispatchEvent(new CustomEvent("sdr:ignore-changed"));
  } catch (_) {}
  pageActions().render();
  return true;
}

// Opening a card shows the snapshot detail (no box request: a delisted
// scene would fail the lookup by design).
function openIgnDetail(kind: IgnoreKind, row: IgnoreRow): void {
  const overlay = el("div", "sdr-dp-modal-overlay");
  let backId = 0;
  // Every close path (×, overlay click, restore, the close button) goes
  // through here, so the back-button layer is released too; otherwise a
  // mobile user has to press back an extra time to leave the page.
  function shutdown() {
    overlay.remove();
    if (backId) {
      releaseBackButton(backId);
      backId = 0;
    }
  }
  bindOverlayClose(overlay, shutdown);
  const m = el("div", "sdr-dp-modal sdr-dp-igmodal");
  const close = el<HTMLButtonElement>("button", "sdr-dp-modal-close", "&times;");
  close.type = "button";
  close.addEventListener("click", shutdown);
  m.appendChild(close);
  const body = el("div", "sdr-dp-modal-body");

  if (kind === "scenes") {
    if (row.cover) {
      const im = document.createElement("img");
      im.className = "sdr-dp-igcover";
      im.loading = "lazy";
      im.alt = row.title || "";
      im.src = row.cover;
      im.onerror = function () {
        this.remove();
      };
      body.appendChild(im);
    }
    body.appendChild(
      el("div", "sdr-dp-igmodaltitle", row.title || row.code || row.key)
    );
    const meta = [row.code, row.studio, row.date].filter(Boolean).join(" · ");
    if (meta) body.appendChild(el("div", "sdr-dp-igmodalmeta", meta));
    // Performer names get a border each (2026-10-29): a run of names
    // joined by "·" has no visible boundaries, especially with the spaces
    // in Japanese names. The chips also let a long list wrap naturally.
    if ((row.p || []).length) {
      const pwrap = el("div", "sdr-dp-igchips");
      (row.p || []).forEach((nm) => {
        pwrap.appendChild(el("span", "sdr-dp-igchip", nm));
      });
      body.appendChild(pwrap);
    }
    body.appendChild(
      el(
        "div",
        "sdr-dp-igmodalmeta",
        t("dp.ignored.ignoredAt", {
          date: new Date(row.at || 0).toLocaleString(),
        })
      )
    );
  } else {
    // The avatar is portrait 132×198, the same size as the "find
    // performer" dialog's .sdr-find-photo-frame (2026-10-30). Stacked,
    // that leaves a 200-pixel dead zone on the right, so this uses the
    // same columns: avatar left, information right.
    const pbody = el("div", "sdr-dp-igbody");
    const pmain = el("div", "sdr-dp-igmain");
    if (row.image) {
      const av = document.createElement("img");
      av.className = "sdr-dp-igavatar";
      av.alt = row.name || "";
      av.src = row.image;
      av.onerror = function () {
        this.remove();
      };
      pbody.appendChild(av);
    }
    pbody.appendChild(pmain);
    body.appendChild(pbody);
    pmain.appendChild(el("div", "sdr-dp-igmodaltitle", row.name || row.key));
    // Everything the snapshot has is shown, at no network cost: flag,
    // gender, age, birthday, source id. It mixes an <img> (the flag) with
    // coloured glyphs, so the row is built from nodes rather than text.
    const ag = ageFromBirth(row.birthdate);
    const facts = el("div", "sdr-dp-igmodalmeta sdr-dp-igfacts");
    const fl = flagNode(row.country);
    if (fl) facts.appendChild(fl);
    else if (row.country)
      facts.appendChild(el("span", null, String(row.country).toUpperCase()));
    const gm = genderNode(row.gender);
    if (gm) facts.appendChild(gm);
    if (ag != null)
      facts.appendChild(el("span", null, t("dp.ignored.age", { n: ag })));
    if (row.birthdate)
      facts.appendChild(
        el("span", null, t("dp.perf.born", { date: row.birthdate }))
      );
    if (facts.childNodes.length) pmain.appendChild(facts);
    if ((row.alias_list || []).length) {
      const awrap = el("div", "sdr-dp-igchips");
      (row.alias_list || []).forEach((nm) => {
        awrap.appendChild(el("span", "sdr-dp-igchip", nm));
      });
      pmain.appendChild(awrap);
    }
    // The key is "endpoint:stashId" and the endpoint can be a URL (which
    // has its own colons), so split from the right: show "Source StashDB ·
    // #id", not "Source https · //stashdb.org/graphql".
    const kp = ignKeyParts(row.key);
    if (kp.id) {
      pmain.appendChild(
        el(
          "div",
          "sdr-dp-igmodalmeta dim",
          t("dp.ignored.source", {
            name: ignSourceName(row.key),
            id: kp.id,
          })
        )
      );
    }
    // "Ignored at" follows the information column (it used to sit at the
    // modal's bottom; after the split, the end of the right column reads
    // better).
    pmain.appendChild(
      el(
        "div",
        "sdr-dp-igmodalmeta dim",
        t("dp.ignored.ignoredAt", {
          date: new Date(row.at || 0).toLocaleString(),
        })
      )
    );
  }

  const acts = el("div", "sdr-dp-pfactions");
  const ok = el<HTMLButtonElement>(
    "button",
    "sdr-dp-btn primary",
    t("dp.ignored.restore")
  );
  ok.type = "button";
  ok.addEventListener("click", () => {
    if (restoreIgn(kind, row.key)) shutdown();
  });
  acts.appendChild(ok);
  const no = el<HTMLButtonElement>(
    "button",
    "sdr-dp-btn ghost",
    t("modal.close")
  );
  no.type = "button";
  no.addEventListener("click", shutdown);
  acts.appendChild(no);
  body.appendChild(acts);

  m.appendChild(body);
  guardScrollChain(overlay);
  overlay.appendChild(m);
  document.body.appendChild(overlay);
  backId = holdBackButton(shutdown); // back button closes (mobile)
}

// Restore all: a confirmation dialog (a large irreversible action does
// not use the four-second two-click confirm).
function confirmRestoreAll(kind: IgnoreKind): void {
  const n = ignRows(kind).length;
  if (!n) return;
  const isScene = kind === "scenes";
  const overlay = el("div", "sdr-dp-modal-overlay");
  let backId = 0;
  function shutdown() {
    overlay.remove();
    if (backId) {
      releaseBackButton(backId);
      backId = 0;
    }
  }
  bindOverlayClose(overlay, shutdown);
  const m = el("div", "sdr-dp-modal sdr-dp-igmodal");
  const body = el("div", "sdr-dp-modal-body");
  body.appendChild(
    el("div", "sdr-dp-igmodaltitle", t("dp.ignored.restoreAll"))
  );
  body.appendChild(
    el(
      "div",
      "sdr-dp-igmodalmeta",
      isScene
        ? t("dp.ignored.restoreAllScenes", { n })
        : t("dp.ignored.restoreAllPerformers", { n })
    )
  );
  const acts = el("div", "sdr-dp-pfactions");
  const yes = el<HTMLButtonElement>(
    "button",
    "sdr-dp-btn primary",
    t("dp.ignored.restoreCount", { n })
  );
  yes.type = "button";
  yes.addEventListener("click", () => {
    const r = store().restoreAll(kind);
    shutdown();
    if (!r.ok) {
      toast(t("dp.ignored.restoreFailed"), { duration: 6000 });
      return;
    }
    try {
      window.dispatchEvent(new CustomEvent("sdr:ignore-changed"));
    } catch (_) {}
    state.page = 1;
    pageActions().render();
  });
  acts.appendChild(yes);
  const no = el<HTMLButtonElement>(
    "button",
    "sdr-dp-btn ghost",
    t("dp.ignored.cancel")
  );
  no.type = "button";
  no.addEventListener("click", shutdown);
  acts.appendChild(no);
  body.appendChild(acts);
  m.appendChild(body);
  guardScrollChain(overlay);
  overlay.appendChild(m);
  document.body.appendChild(overlay);
  backId = holdBackButton(shutdown); // back button cancels (mobile)
}

function exportIgnored(): void {
  try {
    const txt = store().exportJSON();
    const blob = new Blob([txt], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download =
      "stashDiscover-ravend-ignored-" + localDateStr(new Date()) + ".json";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 1000);
    toast(t("dp.ignored.exported"));
  } catch (e) {
    toast(
      t("dp.ignored.exportFailed", {
        error: (e as Error)?.message || String(e),
      }),
      { duration: 6000 }
    );
  }
}

// Import: reads an exported JSON and only adds records the local store
// does not have (an existing decision is never overwritten). A hidden
// file input drives the system picker; no third-party dependency.
function importIgnored(): void {
  const inp = document.createElement("input");
  inp.type = "file";
  inp.accept = "application/json,.json";
  inp.style.display = "none";
  inp.addEventListener("change", () => {
    const f = inp.files && inp.files[0];
    inp.remove();
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      let res = null;
      try {
        res = store().importJSON(String(rd.result || ""));
      } catch (e) {
        res = {
          ok: false,
          error: (e as Error)?.message || String(e),
          added: 0,
          skipped: 0,
        };
      }
      if (!res.ok) {
        toast(t("dp.ignored.importFailed", { error: res.error || "" }), {
          duration: 6000,
        });
        return;
      }
      try {
        window.dispatchEvent(new CustomEvent("sdr:ignore-changed"));
      } catch (_) {}
      state.page = 1;
      pageActions().render();
      // Report invalid entries instead of dropping them silently
      // (2026-10-30). A file newer than the plugin gets a note: unknown
      // fields only lose some display, never write anything wrong.
      let note = "";
      if (res.invalid) {
        note += " · " + t("dp.ignored.malformed", { n: res.invalid });
      }
      if ((res.fileVersion || 0) > 1) {
        note +=
          " · " + t("dp.ignored.newerFile", { version: res.fileVersion || 1 });
      }
      toast(
        t("dp.ignored.imported", {
          added: res.added,
          skipped: res.skipped,
        }) + note,
        { duration: note ? 8000 : 5000 }
      );
    };
    rd.onerror = () => {
      toast(t("dp.ignored.readFailed"));
    };
    rd.readAsText(f);
  });
  document.body.appendChild(inp);
  inp.click();
}

export function renderIgnored(c: HTMLElement): void {
  const count = store().count();
  const trimmed = store().trimmed();
  const prefs = dpPrefs();
  const perPage = toNum(prefs.perPage, 24);

  // One row at the top: search box, scenes/performers switch and counts
  // (§7.1).
  const head = el("div", "sdr-dp-ignhead");
  const wrap = el("label", "sdr-dp-ignsearch");
  const input = document.createElement("input");
  input.type = "search";
  input.value = _ignQ;
  input.placeholder = t("dp.ignored.search");
  input.setAttribute("aria-label", t("dp.ignored.searchAria"));
  let debounce: ReturnType<typeof setTimeout> | undefined;
  input.addEventListener("input", () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      _ignQ = input.value;
      state.page = 1; // a new query resets to the first page
      pageActions().render();
    }, 150);
  });
  wrap.appendChild(input);
  head.appendChild(wrap);

  const rows = ignRows(_ignTab);
  const isScene = _ignTab === "scenes";

  // Performer cards want a flag, age and gender, but old records (and
  // those ignored from scene.performers) hold only the name in their
  // snapshot. Ask for a box findPerformer backfill here; sdr:ign-enriched
  // repaints when it lands (the main bundle does at most 12 at a time and
  // never repeats one).
  if (!isScene && rows.length && store()?.backfillPerformers) {
    try {
      store().backfillPerformers?.(12);
    } catch (_) {}
  }

  const tabs = el("div", "sdr-dp-tabs sdr-dp-subtabs sdr-dp-igntabs");
  (
    [
      ["scenes", t("dp.ignored.tabScenes", { n: count.scenes })],
      ["performers", t("dp.ignored.tabPerformers", { n: count.performers })],
    ] as Array<[IgnoreKind, string]>
  ).forEach((pair) => {
    const b = el<HTMLButtonElement>(
      "button",
      "sdr-dp-tab" + (_ignTab === pair[0] ? " on" : ""),
      pair[1]
    );
    b.type = "button";
    // The match count goes on the title: with the inline "N total" gone,
    // hover still reports it.
    if (_ignQ && _ignTab === pair[0]) {
      b.title = t("dp.ignored.matched", { n: rows.length });
      b.textContent = pair[1] + " · " + rows.length;
    }
    b.addEventListener("click", () => {
      if (_ignTab === pair[0]) return;
      _ignTab = pair[0];
      state.page = 1; // switching the tab keeps the query, resets the page
      pageActions().render();
    });
    tabs.appendChild(b);
  });
  head.appendChild(tabs);

  // The count is no longer its own line (2026-10-29): the tab already
  // reads "Scenes · 3", and "3 total" repeated the same number while
  // widening the row.

  const tools = el("div", "sdr-dp-igntools");
  // Page size (2026-10-30) sits before the three action buttons: it only
  // changes how many rows this screen holds, which is "how it displays";
  // restore, export and import are actions, and actions come last.
  const sizes = [24, 48, 96];
  if (sizes.indexOf(perPage) === -1) sizes.unshift(perPage);
  const ppSel = document.createElement("select");
  ppSel.className = "sdr-dp-ignpp";
  ppSel.title = t("dp.shell.perPage");
  ppSel.setAttribute("aria-label", t("dp.shell.perPage"));
  sizes.forEach((n) => {
    const o = document.createElement("option");
    o.value = String(n);
    o.textContent = t("dp.shell.perPageOption", { n });
    if (perPage === n) o.selected = true;
    ppSel.appendChild(o);
  });
  ppSel.addEventListener("change", function () {
    dpSetPrefs({ perPage: parseInt(this.value, 10) || 24 });
    state.page = 1;
    pageActions().render();
  });
  tools.appendChild(ppSel);

  // All three actions are solid since 2026-10-29, with colour for
  // priority:
  //   restore all = primary (the only destructive action, so it leads)
  //   export = neutral grey   import = green (adds records back)
  const allBtn = el<HTMLButtonElement>(
    "button",
    "sdr-dp-btn primary sm",
    t("dp.ignored.restoreAll")
  );
  allBtn.type = "button";
  allBtn.disabled = !rows.length;
  allBtn.addEventListener("click", () => {
    confirmRestoreAll(_ignTab);
  });
  tools.appendChild(allBtn);
  const expBtn = el<HTMLButtonElement>(
    "button",
    "sdr-dp-btn solid sm",
    t("dp.ignored.exportBtn")
  );
  expBtn.type = "button";
  expBtn.addEventListener("click", exportIgnored);
  tools.appendChild(expBtn);
  const impBtn = el<HTMLButtonElement>(
    "button",
    "sdr-dp-btn solid gr sm",
    t("dp.ignored.importBtn")
  );
  impBtn.type = "button";
  impBtn.title = t("dp.ignored.importTitle");
  impBtn.addEventListener("click", importIgnored);
  tools.appendChild(impBtn);
  head.appendChild(tools);
  c.appendChild(head);

  // Anything dropped over the cap is said out loud, never silently (§3.2).
  if (trimmed > 0) {
    c.appendChild(
      el("div", "sdr-dp-igntrim", t("dp.ignored.trimmed", { n: trimmed }))
    );
  }

  if (!rows.length) {
    const box = el("div", "sdr-dp-state");
    box.textContent = _ignQ
      ? t("dp.ignored.emptySearch", { q: _ignQ })
      : isScene
        ? t("dp.ignored.emptyScenes")
        : t("dp.ignored.emptyPerformers");
    c.appendChild(box);
    if (_ignQ) {
      const acts = el("div", "sdr-dp-state-acts");
      const clr = el<HTMLButtonElement>(
        "button",
        "sdr-dp-retry",
        t("dp.ignored.clearSearch")
      );
      clr.type = "button";
      clr.addEventListener("click", () => {
        _ignQ = "";
        state.page = 1;
        pageActions().render();
      });
      acts.appendChild(clr);
      c.appendChild(acts);
    }
    return;
  }

  const totalPages = Math.max(1, Math.ceil(rows.length / perPage));
  if (state.page > totalPages) state.page = 1;
  const slice = rows.slice((state.page - 1) * perPage, state.page * perPage);

  const grid = el(
    "div",
    isScene ? "sdr-card-grid sdr-dp-iggrid" : "sdr-dp-grid mini sdr-dp-iggrid"
  );
  slice.forEach((row) => {
    if (isScene) {
      const card = el("div", "sdr-dp-igcard");
      const thumb = el("div", "sdr-dp-igthumb");
      if (row.cover) {
        const im = document.createElement("img");
        im.loading = "lazy";
        im.alt = row.title || "";
        im.src = row.cover;
        im.onerror = function () {
          this.style.visibility = "hidden";
        };
        thumb.appendChild(im);
      } else {
        thumb.appendChild(el("span", "sdr-dp-igph", "?"));
      }
      card.appendChild(thumb);
      card.appendChild(
        el("div", "sdr-dp-igtitle", row.title || row.code || row.key)
      );
      // No code on the small card (2026-10-30): height is limited and the
      // code is the least useful when the title already repeats the work's
      // name. Search still matches the code (see ignRows), and the detail
      // modal keeps its meta row.
      const metaTxt = [row.studio, row.date].filter(Boolean).join(" · ");
      if (metaTxt) card.appendChild(el("div", "sdr-dp-igmeta", metaTxt));
      if ((row.p || []).length)
        card.appendChild(
          el("div", "sdr-dp-igmeta dim", (row.p || []).slice(0, 4).join(" · "))
        );
      const btn = el<HTMLButtonElement>(
        "button",
        "sdr-dp-btn ghost sm sdr-dp-igrestore",
        t("dp.ignored.restore")
      );
      btn.type = "button";
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        restoreIgn("scenes", row.key);
      });
      card.appendChild(btn);
      card.addEventListener("click", () => {
        openIgnDetail("scenes", row);
      });
      grid.appendChild(card);
    } else {
      const pcard = el("div", "sdr-dp-igperf");
      const ava = el("div", "sdr-dp-igperfava");
      const pim = document.createElement("img");
      pim.loading = "lazy";
      pim.alt = row.name || "";
      pim.src = row.image || letterAvatar(row.name);
      pim.onerror = function () {
        this.src = letterAvatar(row.name);
      };
      ava.appendChild(pim);
      pcard.appendChild(ava);
      const info = el("div", "sdr-dp-igperfinfo");
      info.appendChild(el("div", "sdr-dp-mini-name", row.name || row.key));
      // The tags under the name (2026-10-30): flag (image), gender
      // (coloured glyph) and age (computed from birthdate), all from the
      // snapshot taken at ignore time. Older records have none of them →
      // fall back to the aliases, then to the source brand, never leaving
      // an empty card.
      const pag = ageFromBirth(row.birthdate);
      const aliasTxt = (row.alias_list || []).slice(0, 2).join(" · ");
      const sub = el("div", "sdr-dp-mini-sub");
      const pfl = flagNode(row.country);
      if (pfl) sub.appendChild(pfl);
      const pgm = genderNode(row.gender);
      if (pgm) sub.appendChild(pgm);
      if (pag != null)
        sub.appendChild(
          el("span", "sdr-dp-igage", t("dp.ignored.age", { n: pag }))
        );
      if (!sub.childNodes.length)
        sub.textContent = aliasTxt || ignSourceName(row.key);
      if (sub.childNodes.length) info.appendChild(sub);
      info.title = [
        row.name,
        row.country,
        genderMark(row.gender),
        pag != null ? t("dp.ignored.ageShort", { n: pag }) : "",
        aliasTxt,
      ]
        .filter(Boolean)
        .join(" · ");
      pcard.appendChild(info);
      // A zero-height full-width spacer so a narrow screen wraps the
      // restore button onto its own line (see CSS).
      pcard.appendChild(el("div", "sdr-dp-igperf-br"));
      const pbtn = el<HTMLButtonElement>(
        "button",
        "sdr-dp-btn ghost sm",
        t("dp.ignored.restore")
      );
      pbtn.type = "button";
      pbtn.addEventListener("click", (e) => {
        e.stopPropagation();
        restoreIgn("performers", row.key);
      });
      pcard.appendChild(pbtn);
      pcard.addEventListener("click", () => {
        openIgnDetail("performers", row);
      });
      grid.appendChild(pcard);
    }
  });
  c.appendChild(grid);
  const pb = pagerBar(
    "ignored",
    rows.length,
    totalPages,
    perPage,
    { plain: true },
    pagerContext()
  );
  if (pb) c.appendChild(pb);
  layoutCardGrid();
}
