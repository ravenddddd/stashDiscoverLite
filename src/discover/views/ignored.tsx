/**
 * The ignored records manager.
 *
 * It has no navigation tab of its own: the settings card, the follow view's
 * notice bar and the undo toast all open it. Every row comes from the local
 * snapshot — an ignored scene may have been delisted from the source, so a
 * lookup would fail by design.
 */
import { t } from "@/lib/i18n";
import { getReactDOM, React } from "@/ui/react";
import {
  bindOverlayClose,
  guardScrollChain,
  holdBackButton,
  ignoreStore,
  localDateStr,
  releaseBackButton,
  toast,
} from "../bridge";
import { pageActions } from "../context";
import { dpPrefs, dpSetPrefs, pageState as state, toNum } from "../state";
import { letterAvatar } from "../ui/dom";
import { Pager } from "../ui/pager";
import { ageFromBirth, GenderGlyph, genderSymbol } from "./perf-head";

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

// ═══ Ignored manager (§7 / §7.1) ═══════════════════════════════════
// The tab and the query live at module level: leaving the view and coming
// back keeps the reader's place, as the plain renderer did.
let _ignTab: IgnoreKind = "scenes";
let _ignQ = "";

// The same normalization the tag merge uses: NFKC (full-width to
// half-width), lower case, separators removed. Stronger than focused's
// normalizedName (NFC plus whitespace), so ＡＩＫＡ and Aika-Honda both match.
function ignNorm(s: unknown): string {
  let text = String(s == null ? "" : s);
  try {
    text = text.normalize("NFKC");
  } catch (_) {
    /* the platform already gives NFC */
  }
  return text.toLowerCase().replace(/[\s·、，,。/\-—_・]+/g, "");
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

/**
 * A country flag, from the same source and size the performer cards use.
 * Windows' emoji font turns a regional-indicator pair into two letters, so
 * the flag is an image; only a failed load falls back to the letters.
 */
function FlagIcon(props: { cc?: string }): unknown {
  const c = String(props.cc || "")
    .trim()
    .toUpperCase();
  const [failed, setFailed] = React.useState(false);
  if (!/^[A-Z]{2}$/.test(c)) return null;
  if (failed) return <span className="sdr-dp-flag-cc">{c}</span>;
  return (
    <img
      className="sdr-dp-flag"
      src={`https://flagcdn.com/w40/${c.toLowerCase()}.png`}
      alt={c}
      title={c}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

// Gender symbols are tinted: fixed hues rather than the theme accent, which
// under some themes turns two categories the same blue.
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
  } catch (_) {
    /* the list refreshes on the next paint anyway */
  }
  pageActions().render();
  return true;
}

/** A modal shell: overlay, scroll guard, overlay-click close, back button. */
function IgnoredModalShell(props: {
  children: unknown;
  onClose: () => void;
}): unknown {
  const overlay = React.useRef<HTMLDivElement | null>(null);
  const close = React.useRef(props.onClose);
  close.current = props.onClose;
  const backId = React.useRef(0);

  React.useLayoutEffect(() => {
    const node = overlay.current;
    if (!node) return undefined;
    bindOverlayClose(node, () => close.current());
    guardScrollChain(node);
    return undefined;
  }, []);
  React.useLayoutEffect(() => {
    backId.current = holdBackButton(() => close.current());
    return () => {
      if (backId.current) releaseBackButton(backId.current);
    };
  }, []);

  return (
    <div className="sdr-dp-modal-overlay" ref={overlay}>
      <div className="sdr-dp-modal sdr-dp-igmodal">
        <button
          type="button"
          className="sdr-dp-modal-close"
          onClick={() => close.current()}
        >
          ×
        </button>
        <div className="sdr-dp-modal-body">{props.children}</div>
      </div>
    </div>
  );
}

function portal(node: unknown): unknown {
  return getReactDOM()?.createPortal?.(node, document.body) ?? node;
}

function IgnoredDetail(props: {
  kind: IgnoreKind;
  row: IgnoreRow;
  onClose: () => void;
}): unknown {
  const row = props.row;
  const isScene = props.kind === "scenes";
  const facts: unknown[] = [];
  if (!isScene) {
    const age = ageFromBirth(row.birthdate);
    const cc = String(row.country || "")
      .trim()
      .toUpperCase();
    if (row.country) {
      facts.push(
        /^[A-Z]{2}$/.test(cc) ? (
          <FlagIcon key="flag" cc={cc} />
        ) : (
          <span key="flag">{cc}</span>
        )
      );
    }
    if (genderSymbol(row.gender)) {
      facts.push(<GenderGlyph key="gender" gender={row.gender} />);
    }
    if (age != null) {
      facts.push(<span key="age">{t("dp.ignored.age", { n: age })}</span>);
    }
    if (row.birthdate) {
      facts.push(
        <span key="born">{t("dp.perf.born", { date: row.birthdate })}</span>
      );
    }
  }
  const meta = [row.code, row.studio, row.date].filter(Boolean).join(" · ");
  const keyParts = ignKeyParts(row.key);

  return portal(
    <IgnoredModalShell onClose={props.onClose}>
      {isScene ? (
        <>
          {row.cover ? (
            <img
              className="sdr-dp-igcover"
              loading="lazy"
              alt={row.title || ""}
              src={row.cover}
              onError={(event: Event) => {
                (event.currentTarget as HTMLImageElement).style.display =
                  "none";
              }}
            />
          ) : null}
          <div className="sdr-dp-igmodaltitle">
            {row.title || row.code || row.key}
          </div>
          {meta ? <div className="sdr-dp-igmodalmeta">{meta}</div> : null}
          {row.p.length ? (
            <div className="sdr-dp-igchips">
              {row.p.map((name, index) => (
                <span className="sdr-dp-igchip" key={`${name}:${index}`}>
                  {name}
                </span>
              ))}
            </div>
          ) : null}
          <div className="sdr-dp-igmodalmeta">
            {t("dp.ignored.ignoredAt", {
              date: new Date(row.at || 0).toLocaleString(),
            })}
          </div>
        </>
      ) : (
        // The avatar is portrait 132×198, the same size as the "find
        // performer" dialog's frame: avatar left, information right.
        <div className="sdr-dp-igbody">
          {row.image ? (
            <img
              className="sdr-dp-igavatar"
              alt={row.name || ""}
              src={row.image}
              onError={(event: Event) => {
                (event.currentTarget as HTMLImageElement).style.display =
                  "none";
              }}
            />
          ) : null}
          <div className="sdr-dp-igmain">
            <div className="sdr-dp-igmodaltitle">{row.name || row.key}</div>
            {facts.some((fact) => fact !== null && fact !== undefined) ? (
              <div className="sdr-dp-igmodalmeta sdr-dp-igfacts">{facts}</div>
            ) : null}
            {row.alias_list.length ? (
              <div className="sdr-dp-igchips">
                {row.alias_list.map((name, index) => (
                  <span className="sdr-dp-igchip" key={`${name}:${index}`}>
                    {name}
                  </span>
                ))}
              </div>
            ) : null}
            {keyParts.id ? (
              <div className="sdr-dp-igmodalmeta dim">
                {t("dp.ignored.source", {
                  name: ignSourceName(row.key),
                  id: keyParts.id,
                })}
              </div>
            ) : null}
            <div className="sdr-dp-igmodalmeta dim">
              {t("dp.ignored.ignoredAt", {
                date: new Date(row.at || 0).toLocaleString(),
              })}
            </div>
          </div>
        </div>
      )}
      <div className="sdr-dp-pfactions">
        <button
          type="button"
          className="sdr-dp-btn primary"
          onClick={() => {
            if (restoreIgn(props.kind, row.key)) props.onClose();
          }}
        >
          {t("dp.ignored.restore")}
        </button>
        <button
          type="button"
          className="sdr-dp-btn ghost"
          onClick={props.onClose}
        >
          {t("modal.close")}
        </button>
      </div>
    </IgnoredModalShell>
  );
}

/** Restore all: a confirmation dialog (a large irreversible action does not
 * use the four-second two-click confirm). */
function IgnoredRestoreAll(props: {
  kind: IgnoreKind;
  count: number;
  onClose: () => void;
}): unknown {
  const isScene = props.kind === "scenes";
  const n = props.count;
  return portal(
    <IgnoredModalShell onClose={props.onClose}>
      <div className="sdr-dp-igmodaltitle">{t("dp.ignored.restoreAll")}</div>
      <div className="sdr-dp-igmodalmeta">
        {isScene
          ? t("dp.ignored.restoreAllScenes", { n })
          : t("dp.ignored.restoreAllPerformers", { n })}
      </div>
      <div className="sdr-dp-pfactions">
        <button
          type="button"
          className="sdr-dp-btn primary"
          onClick={() => {
            const r = store().restoreAll(props.kind);
            props.onClose();
            if (!r.ok) {
              toast(t("dp.ignored.restoreFailed"), { duration: 6000 });
              return;
            }
            try {
              window.dispatchEvent(new CustomEvent("sdr:ignore-changed"));
            } catch (_) {
              /* the list refreshes on the next paint anyway */
            }
            state.page = 1;
            pageActions().render();
          }}
        >
          {t("dp.ignored.restoreCount", { n })}
        </button>
        <button
          type="button"
          className="sdr-dp-btn ghost"
          onClick={props.onClose}
        >
          {t("dp.ignored.cancel")}
        </button>
      </div>
    </IgnoredModalShell>
  );
}

function exportIgnored(): void {
  try {
    const txt = store().exportJSON();
    const blob = new Blob([txt], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `stashDiscover-ravend-ignored-${localDateStr(new Date())}.json`;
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

// Import: reads an exported JSON and only adds records the local store does
// not have (an existing decision is never overwritten). A hidden file input
// drives the system picker; no third-party dependency.
function importIgnored(): void {
  const inp = document.createElement("input");
  inp.type = "file";
  inp.accept = "application/json,.json";
  inp.style.display = "none";
  inp.addEventListener("change", () => {
    const f = inp.files?.[0];
    inp.remove();
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      let res: IgnoreImportResult;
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
      } catch (_) {
        /* the list refreshes on the next paint anyway */
      }
      state.page = 1;
      pageActions().render();
      // Report invalid entries instead of dropping them silently. A file
      // newer than the plugin gets a note: unknown fields only lose some
      // display, never write anything wrong.
      let note = "";
      if (res.invalid) {
        note += ` · ${t("dp.ignored.malformed", { n: res.invalid })}`;
      }
      if ((res.fileVersion || 0) > 1) {
        note += ` · ${t("dp.ignored.newerFile", {
          version: res.fileVersion || 1,
        })}`;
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

function SceneIgnoredCard(props: {
  row: IgnoreRow;
  onOpen: () => void;
}): unknown {
  const row = props.row;
  const meta = [row.studio, row.date].filter(Boolean).join(" · ");
  return (
    <div className="sdr-dp-igcard" onClick={props.onOpen}>
      <div className="sdr-dp-igthumb">
        {row.cover ? (
          <img
            loading="lazy"
            alt={row.title || ""}
            src={row.cover}
            onError={(event: Event) => {
              (event.currentTarget as HTMLImageElement).style.visibility =
                "hidden";
            }}
          />
        ) : (
          <span className="sdr-dp-igph">?</span>
        )}
      </div>
      <div className="sdr-dp-igtitle">{row.title || row.code || row.key}</div>
      {/* No code on the small card: height is limited and the code is the
          least useful when the title already repeats the work's name. */}
      {meta ? <div className="sdr-dp-igmeta">{meta}</div> : null}
      {row.p.length ? (
        <div className="sdr-dp-igmeta dim">{row.p.slice(0, 4).join(" · ")}</div>
      ) : null}
      <button
        type="button"
        className="sdr-dp-btn ghost sm sdr-dp-igrestore"
        onClick={(event: Event) => {
          event.stopPropagation();
          restoreIgn("scenes", row.key);
        }}
      >
        {t("dp.ignored.restore")}
      </button>
    </div>
  );
}

function PerformerIgnoredCard(props: {
  row: IgnoreRow;
  onOpen: () => void;
}): unknown {
  const row = props.row;
  const age = ageFromBirth(row.birthdate);
  const aliasTxt = row.alias_list.slice(0, 2).join(" · ");
  const facts: unknown[] = [];
  const cc = String(row.country || "")
    .trim()
    .toUpperCase();
  if (row.country) {
    facts.push(
      /^[A-Z]{2}$/.test(cc) ? (
        <FlagIcon key="flag" cc={cc} />
      ) : (
        <span key="flag">{cc}</span>
      )
    );
  }
  if (genderSymbol(row.gender)) {
    if (genderSymbol(row.gender)) {
      facts.push(<GenderGlyph key="gender" gender={row.gender} />);
    }
  }
  if (age != null) {
    facts.push(<span key="age">{t("dp.ignored.age", { n: age })}</span>);
  }
  const title = [
    row.name,
    row.country,
    genderMark(row.gender),
    age != null ? t("dp.ignored.ageShort", { n: age }) : "",
    aliasTxt,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="sdr-dp-igperf" onClick={props.onOpen}>
      <div className="sdr-dp-igperfava">
        <img
          loading="lazy"
          alt={row.name || ""}
          src={row.image || letterAvatar(row.name)}
          onError={(event: Event) => {
            (event.currentTarget as HTMLImageElement).src = letterAvatar(
              row.name
            );
          }}
        />
      </div>
      <div className="sdr-dp-igperfinfo" title={title}>
        <div className="sdr-dp-mini-name">{row.name || row.key}</div>
        {facts.length ? (
          <div className="sdr-dp-mini-sub">{facts}</div>
        ) : (
          <div className="sdr-dp-mini-sub">
            {aliasTxt || ignSourceName(row.key)}
          </div>
        )}
      </div>
      {/* A zero-height full-width spacer so a narrow screen wraps the restore
          button onto its own line (see CSS). */}
      <div className="sdr-dp-igperf-br" />
      <button
        type="button"
        className="sdr-dp-btn ghost sm"
        onClick={(event: Event) => {
          event.stopPropagation();
          restoreIgn("performers", row.key);
        }}
      >
        {t("dp.ignored.restore")}
      </button>
    </div>
  );
}

export function IgnoredView(): unknown {
  const count = store().count();
  const trimmed = store().trimmed();
  const perPage = toNum(dpPrefs().perPage, 24);
  const [typed, setTyped] = React.useState(_ignQ);
  const [detail, setDetail] = React.useState<{
    kind: IgnoreKind;
    row: IgnoreRow;
  } | null>(null);
  const [restoreAll, setRestoreAll] = React.useState<IgnoreKind | null>(null);
  const debounce = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined
  );

  const rows = ignRows(_ignTab);
  const isScene = _ignTab === "scenes";

  // Performer cards want a flag, age and gender, but old records hold only
  // the name in their snapshot. Ask for a box backfill here; sdr:ign-enriched
  // repaints when it lands (the main bundle does at most 12 at a time and
  // never repeats one).
  React.useEffect(() => {
    if (isScene || !rows.length) return;
    try {
      store().backfillPerformers?.(12);
    } catch (_) {
      /* the cards keep the snapshot's fields */
    }
  });

  const sizes = [24, 48, 96];
  if (sizes.indexOf(perPage) === -1) sizes.unshift(perPage);
  const totalPages = Math.max(1, Math.ceil(rows.length / perPage));
  if (state.page > totalPages) state.page = 1;
  const slice = rows.slice((state.page - 1) * perPage, state.page * perPage);

  return (
    <>
      <div className="sdr-dp-ignhead">
        <label className="sdr-dp-ignsearch">
          <input
            type="search"
            value={typed}
            placeholder={t("dp.ignored.search")}
            aria-label={t("dp.ignored.searchAria")}
            onChange={(event: Event) => {
              const value = (event.target as HTMLInputElement).value;
              setTyped(value);
              clearTimeout(debounce.current);
              debounce.current = setTimeout(() => {
                _ignQ = value;
                state.page = 1; // a new query resets to the first page
                pageActions().render();
              }, 150);
            }}
          />
        </label>

        <div className="sdr-dp-tabs sdr-dp-subtabs sdr-dp-igntabs">
          {(
            [
              ["scenes", t("dp.ignored.tabScenes", { n: count.scenes })],
              [
                "performers",
                t("dp.ignored.tabPerformers", { n: count.performers }),
              ],
            ] as Array<[IgnoreKind, string]>
          ).map(([kind, label]) => {
            // The match count goes on the title: the tab already reads
            // "Scenes · 3", so the inline count only appears with a query.
            const matched = _ignQ && _ignTab === kind;
            return (
              <button
                key={kind}
                type="button"
                className={`sdr-dp-tab${_ignTab === kind ? " on" : ""}`}
                title={
                  matched
                    ? t("dp.ignored.matched", { n: rows.length })
                    : undefined
                }
                onClick={() => {
                  if (_ignTab === kind) return;
                  _ignTab = kind;
                  state.page = 1; // switching keeps the query, resets the page
                  pageActions().render();
                }}
              >
                {matched ? `${label} · ${rows.length}` : label}
              </button>
            );
          })}
        </div>

        <div className="sdr-dp-igntools">
          {/* Page size comes before the actions: it changes how this screen
              displays; the three buttons change data. */}
          <select
            className="sdr-dp-ignpp"
            title={t("dp.shell.perPage")}
            aria-label={t("dp.shell.perPage")}
            value={String(perPage)}
            onChange={(event: Event) => {
              dpSetPrefs({
                perPage:
                  Number.parseInt(
                    (event.target as HTMLSelectElement).value,
                    10
                  ) || 24,
              });
              state.page = 1;
              pageActions().render();
            }}
          >
            {sizes.map((n) => (
              <option key={n} value={String(n)}>
                {t("dp.shell.perPageOption", { n })}
              </option>
            ))}
          </select>
          {/* restore all = primary (the only destructive action, so it
              leads); export = neutral grey; import = green (adds records
              back). */}
          <button
            type="button"
            className="sdr-dp-btn primary sm"
            disabled={!rows.length}
            onClick={() => setRestoreAll(_ignTab)}
          >
            {t("dp.ignored.restoreAll")}
          </button>
          <button
            type="button"
            className="sdr-dp-btn solid sm"
            onClick={exportIgnored}
          >
            {t("dp.ignored.exportBtn")}
          </button>
          <button
            type="button"
            className="sdr-dp-btn solid gr sm"
            title={t("dp.ignored.importTitle")}
            onClick={importIgnored}
          >
            {t("dp.ignored.importBtn")}
          </button>
        </div>
      </div>

      {/* Anything dropped over the cap is said out loud, never silently. */}
      {trimmed > 0 ? (
        <div className="sdr-dp-igntrim">
          {t("dp.ignored.trimmed", { n: trimmed })}
        </div>
      ) : null}

      {!rows.length ? (
        <>
          <div className="sdr-dp-state">
            {_ignQ
              ? t("dp.ignored.emptySearch", { q: _ignQ })
              : isScene
                ? t("dp.ignored.emptyScenes")
                : t("dp.ignored.emptyPerformers")}
          </div>
          {_ignQ ? (
            <div className="sdr-dp-state-acts">
              <button
                type="button"
                className="sdr-dp-retry"
                onClick={() => {
                  _ignQ = "";
                  setTyped("");
                  state.page = 1;
                  pageActions().render();
                }}
              >
                {t("dp.ignored.clearSearch")}
              </button>
            </div>
          ) : null}
        </>
      ) : (
        <>
          <div
            className={
              isScene
                ? "sdr-card-grid sdr-dp-iggrid"
                : "sdr-dp-grid mini sdr-dp-iggrid"
            }
          >
            {isScene
              ? slice.map((row) => (
                  <SceneIgnoredCard
                    key={row.key}
                    row={row}
                    onOpen={() => setDetail({ kind: "scenes", row })}
                  />
                ))
              : slice.map((row) => (
                  <PerformerIgnoredCard
                    key={row.key}
                    row={row}
                    onOpen={() => setDetail({ kind: "performers", row })}
                  />
                ))}
          </div>
          <Pager
            plain
            total={rows.length}
            totalPages={totalPages}
            perPage={perPage}
          />
        </>
      )}

      {detail ? (
        <IgnoredDetail
          kind={detail.kind}
          row={detail.row}
          onClose={() => setDetail(null)}
        />
      ) : null}
      {restoreAll ? (
        <IgnoredRestoreAll
          kind={restoreAll}
          count={rows.length}
          onClose={() => setRestoreAll(null)}
        />
      ) : null}
    </>
  );
}

/** Mounts the ignored manager into `container` (the content area, or a test). */
