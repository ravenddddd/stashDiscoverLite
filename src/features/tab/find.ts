/**
 * "Look them up on the source": the inline lookup on an unlinked performer.
 *
 * It searches every configured box by name (one box performer profile is not
 * enough — the same person can be on several), shows the matches inline, and
 * links or overwrites the local performer from the chosen result. The edit-panel
 * watcher is the manual path: open Stash's own editor and re-query once an ID
 * lands, instead of asking the user to come back and refresh.
 *
 * Everything here builds its DOM by hand; the entry point is wired into the
 * React panel through `findEntryBtn`/`buildFindBlock`, so a later pass can
 * port it to JSX without touching the caller.
 */
import { callBoxGQL } from "@/api/boxes";
import { callGQL } from "@/api/stash";
import {
  boxCareer,
  boxMeasurements,
  boxUrls,
  buildPerfDetailInput,
  mergeStashIds,
} from "@/data/performer-fields";
import { dedupeStrings, emptyVal, normalizedName, urlHost } from "@/lib/format";
import { boxErrText } from "@/lib/errors";
import { isZh, t } from "@/lib/i18n";
import { ageFromBirthDate, genderLabel } from "@/lib/performer-text";
import { countryCodeOf, regionName } from "@/lib/region";
import type { StashBox } from "@/config/boxes";
import { dpIgnore } from "@/stores/ignore";
import type { PerformerStashId } from "@/features/tab/state/session";
import { sessionState as _state } from "@/features/tab/state/session";
import { boxRateLimiter } from "./data/runtime";
import {
  PERF_UPDATE_MUTATION,
  hasCustomImage,
  loadLocalPerformer,
  loadLocalPerformerFull,
} from "./data/local";
import { loadAndRender, loadMissingScenes } from "./data/paging";
import { isPerformerPath } from "./route";
import { brandNameForEndpoint } from "./data/sources";
import {
  FIND_CARET_SVG,
  FIND_EXT_SVG,
  makeChip,
  makePanelBtn,
  panelDesc,
  panelIcon,
  panelNote,
} from "./ui/bits";
import { renderTabContent } from "./ui/render";

export interface FindCandidate {
  id: string | number;
  name?: string | null;
  disambiguation?: string | null;
  aliases?: string[] | null;
  deleted?: boolean;
  gender?: string | null;
  country?: string | null;
  birth_date?: string | null;
  height?: string | number | null;
  urls?: Array<string | { url?: string | null }> | null;
  images?: Array<{ url?: string }> | null;
  scene_count?: number | null;
}

export interface FindResult {
  box: StashBox;
  boxName: string;
  candidate: FindCandidate;
}

interface FindFailure {
  name: string;
  kind: string;
}

export interface IgnoredPerformerHit {
  key: string;
  rec: unknown;
  endpoint: string;
  stashId: string | number;
}

export interface FindHandlers {
  /** The transient toast (main.ts: dpToast). */
  toast(text: string, options?: Record<string, unknown>): void;
}

let handlers: FindHandlers | null = null;

export function setFindHandlers(next: FindHandlers): void {
  handlers = next;
}

function sourceLabel(box: StashBox): string {
  return brandNameForEndpoint(box.endpoint, box.name || box.endpoint);
}

function findResults(): FindResult[] {
  return _state.findResults as FindResult[];
}

function rowMessage(key: string): { kind?: string; text?: string } | undefined {
  return _state.findRowMsg[key] as { kind?: string; text?: string } | undefined;
}

// ─── Entry points ─────────────────────────────────────────────────────────

export function findEntryBtn(size?: string, kind?: string): HTMLButtonElement {
  const button = makePanelBtn(t("find.entry"), kind || "primary", size || "lg");
  button.title = t("find.entry.title");
  button.onclick = () => {
    _state.findOpen = !_state.findOpen;
    if (!_state.findOpen) {
      _state.findState = "idle";
      _state.findMessage = "";
      _state.findExpandedKey = "";
    }
    renderTabContent();
  };
  return button;
}

/**
 * Where the entry button is offered. "Single vs multi source" counts the
 * configured boxes — the Preferred-box restriction is not a source limit.
 */
export function findEntryVisible(vs: string): boolean {
  if (_state.entityType === "studio") return false;
  const multi = (_state.allBoxes || []).length > 1;
  if (vs === "no-ids") return true;
  if (vs === "empty") return multi || _state.preferredFallback;
  if (vs === "no-match" || vs === "content" || vs === "ignored-hidden") {
    return _state.preferredFallback;
  }
  return false;
}

export function buildFindBlock(): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "sdr-find";

  const row = document.createElement("div");
  row.className = "sdr-find-row";

  const input = document.createElement("input");
  input.type = "text";
  input.className = "clearable-text-field form-control";
  input.placeholder = t("find.placeholder");
  input.value = _state.findTerm || _state.performerName || "";

  const submit = () => {
    const term = (input.value || "").trim();
    if (!term) {
      input.focus();
      return;
    }
    _state.findTerm = term;
    _state.findState = "loading";
    _state.findMessage = "";
    renderTabContent();
    runFindPerformer(term);
  };

  const goButton = makePanelBtn(t("find.search"), "primary", "sm");
  goButton.onclick = submit;
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      submit();
    }
  });

  row.appendChild(input);
  row.appendChild(goButton);
  wrap.appendChild(row);

  if (_state.findState === "loading") {
    wrap.appendChild(panelNote(t("find.searching"), true, false));
  } else if (_state.findState === "fail") {
    wrap.appendChild(
      panelNote(
        t("find.failed", { message: _state.findMessage || "" }),
        false,
        true
      )
    );
  } else if (_state.findState === "empty") {
    wrap.appendChild(panelNote(t("find.empty"), false, false));
  } else if (_state.findResults.length) {
    const list = document.createElement("div");
    list.className = "sdr-find-list";
    for (const result of findResults()) list.appendChild(buildFindRow(result));
    wrap.appendChild(list);
  }
  return wrap;
}

// ─── Rows ─────────────────────────────────────────────────────────────────

/** Accordion key: one expanded result at a time. */
function findRowKey(result: FindResult): string {
  return `${String(result.box.endpoint).toLowerCase()}:${String(
    result.candidate.id
  )}`;
}

/** The image the expanded row is showing — "last viewed = selected". */
function selectedImageUrl(result: FindResult): string {
  const images = result.candidate.images || [];
  if (!images.length) return "";
  let index =
    _state.findExpandedKey === findRowKey(result)
      ? _state.findImageIdx || 0
      : 0;
  if (index < 0 || index >= images.length) index = 0;
  return images[index]?.url ?? "";
}

function appendExtIcon(button: HTMLButtonElement): HTMLButtonElement {
  const icon = document.createElement("span");
  icon.className = "sdr-btn-icon";
  icon.innerHTML = FIND_EXT_SVG;
  button.appendChild(icon);
  return button;
}

function makeCountryFlag(cc: string, className?: string): HTMLImageElement {
  const image = document.createElement("img");
  image.className = className || "sdr-find-flag";
  image.src = `https://flagcdn.com/w40/${cc.toLowerCase()}.png`;
  image.alt = cc;
  image.onerror = () => {
    image.replaceWith(document.createTextNode(cc));
  };
  return image;
}

/** Small outlined badge for overflow counts and numeric values. */
function makeFindBadge(text: string): HTMLElement {
  const badge = document.createElement("span");
  badge.className = "sdr-find-badge";
  badge.textContent = text;
  return badge;
}

/** The local performer's stash_id for this box ("" when not linked to it). */
function localStashIdForBox(result: FindResult): string {
  const hit = (_state.performerStashIds || []).find(
    (link) =>
      link.endpoint &&
      result.box.endpoint &&
      String(link.endpoint).toLowerCase() ===
        String(result.box.endpoint).toLowerCase()
  );
  return hit ? String(hit.stash_id || "") : "";
}

function buildFindRow(result: FindResult): HTMLElement {
  const key = findRowKey(result);
  const expanded = _state.findExpandedKey === key;
  const item = document.createElement("div");
  item.className = "sdr-find-item" + (expanded ? " is-open" : "");

  const main = document.createElement("div");
  main.className = "sdr-find-main";
  main.setAttribute("role", "button");
  main.setAttribute("aria-expanded", expanded ? "true" : "false");

  const images = result.candidate.images || [];
  const thumbUrl = images[0]?.url ?? "";
  if (thumbUrl) {
    const image = document.createElement("img");
    image.className = "sdr-find-avatar";
    image.src = thumbUrl;
    image.alt = "";
    image.loading = "lazy";
    main.appendChild(image);
  } else {
    const placeholder = document.createElement("div");
    placeholder.className = "sdr-find-avatar sdr-find-avatar--empty";
    placeholder.textContent = String(result.candidate.name || "?")
      .slice(0, 1)
      .toUpperCase();
    main.appendChild(placeholder);
  }

  const info = document.createElement("div");
  info.className = "sdr-find-info";

  // Name line: name · flag · gender · age. Only the name is full size.
  const name = document.createElement("div");
  name.className = "sdr-find-name";
  const nameMain = document.createElement("span");
  nameMain.className = "sdr-find-name-main";
  nameMain.textContent = result.candidate.name || "";
  name.appendChild(nameMain);
  const meta = document.createElement("span");
  meta.className = "sdr-find-meta";
  const cc = countryCodeOf(result.candidate.country ?? undefined);
  if (cc) {
    meta.appendChild(document.createTextNode(" · "));
    meta.appendChild(makeCountryFlag(cc));
  }
  const gender = genderLabel(result.candidate.gender);
  if (gender) meta.appendChild(document.createTextNode(` · ${gender}`));
  const age = ageFromBirthDate(result.candidate.birth_date);
  if (age) {
    meta.appendChild(
      document.createTextNode(` · ${t("performer.age", { age })}`)
    );
  }
  if (meta.childNodes.length) name.appendChild(meta);
  info.appendChild(name);

  // Aliases only, with the hidden count as an outlined badge.
  const aliases = result.candidate.aliases || [];
  if (aliases.length) {
    const sub = document.createElement("div");
    sub.className = "sdr-find-sub";
    sub.appendChild(document.createTextNode(aliases.slice(0, 3).join(" / ")));
    if (aliases.length > 3) {
      sub.appendChild(document.createTextNode(" "));
      sub.appendChild(makeFindBadge(`+${aliases.length - 3}`));
    }
    info.appendChild(sub);
  }
  main.appendChild(info);

  // Source badge: same ID = linked; same box, another ID = already has one;
  // box not linked at all = plain label.
  const right = document.createElement("div");
  right.className = "sdr-find-right";
  const localId = localStashIdForBox(result);
  if (
    localId &&
    localId.toLowerCase() === String(result.candidate.id).toLowerCase()
  ) {
    right.appendChild(
      makeChip(t("find.linked", { box: result.boxName }), "ok")
    );
  } else if (localId) {
    right.appendChild(
      makeChip(t("find.hasId", { box: result.boxName }), "dim")
    );
  } else {
    right.appendChild(makeChip(result.boxName, "muted"));
  }
  main.appendChild(right);

  const caret = document.createElement("span");
  caret.className = "sdr-find-caret";
  caret.innerHTML = FIND_CARET_SVG;
  main.appendChild(caret);

  main.onclick = () => {
    _state.findExpandedKey = expanded ? "" : key;
    _state.findImageIdx = 0;
    renderTabContent();
  };
  item.appendChild(main);

  if (expanded) item.appendChild(buildFindDetail(result, key));
  return item;
}

function findField(label: string, valueNode: Node): HTMLElement {
  const row = document.createElement("div");
  row.className = "sdr-find-field";
  const labelElement = document.createElement("span");
  labelElement.className = "sdr-find-field-label";
  labelElement.textContent = label;
  row.appendChild(labelElement);
  row.appendChild(valueNode);
  return row;
}

function findFieldText(label: string, text: string): HTMLElement {
  const value = document.createElement("span");
  value.className = "sdr-find-field-value";
  value.textContent = text;
  return findField(label, value);
}

/** Expanded detail: big photo viewer (arrows outside, lazy) + fields + actions. */
function buildFindDetail(result: FindResult, key: string): HTMLElement {
  const candidate = result.candidate;
  const detail = document.createElement("div");
  detail.className = "sdr-find-detail";

  // ── Photo column ──
  const images = (candidate.images || []).filter((image) => image?.url);
  let index = _state.findImageIdx || 0;
  if (index < 0 || index >= images.length) index = 0;

  const photo = document.createElement("div");
  photo.className = "sdr-find-photo";

  const frame = document.createElement("div");
  frame.className = "sdr-find-photo-frame";
  let photoImage: HTMLImageElement | null = null;
  if (images.length) {
    photoImage = document.createElement("img");
    photoImage.className = "sdr-find-photo-img";
    photoImage.alt = "";
    photoImage.src = images[index]?.url ?? "";
    frame.appendChild(photoImage);
  } else {
    const empty = document.createElement("div");
    empty.className = "sdr-find-photo-empty";
    empty.textContent = t("find.noImage");
    frame.appendChild(empty);
  }

  const counter = document.createElement("span");
  counter.className = "sdr-find-photo-count";
  counter.textContent = images.length ? `${index + 1} / ${images.length}` : "";
  frame.appendChild(counter);

  type NavButton = HTMLButtonElement & { _sdrDir?: number };
  const navs: NavButton[] = [];
  const navButton = (direction: number): NavButton => {
    const button = document.createElement("button") as NavButton;
    button.type = "button";
    button.className = "sdr-find-photo-nav";
    button.textContent = direction < 0 ? "‹" : "›";
    button.title = direction < 0 ? t("find.previous") : t("find.next");
    button.disabled = direction < 0 ? index <= 0 : index >= images.length - 1;
    button.onclick = (event) => {
      event.stopPropagation();
      const next = index + direction;
      if (next < 0 || next >= images.length) return;
      index = next;
      _state.findImageIdx = index;
      if (photoImage) photoImage.src = images[index]?.url ?? "";
      counter.textContent = `${index + 1} / ${images.length}`;
      for (const nav of navs) {
        nav.disabled =
          (nav._sdrDir ?? 0) < 0 ? index <= 0 : index >= images.length - 1;
      }
    };
    button._sdrDir = direction;
    navs.push(button);
    return button;
  };

  if (images.length > 1) photo.appendChild(navButton(-1));
  photo.appendChild(frame);
  if (images.length > 1) photo.appendChild(navButton(1));
  detail.appendChild(photo);

  // ── Fields column ──
  const column = document.createElement("div");
  column.className = "sdr-find-detail-col";

  const fields = document.createElement("div");
  fields.className = "sdr-find-fields";

  const gender = genderLabel(candidate.gender);
  if (gender) fields.appendChild(findFieldText(t("find.gender"), gender));

  const cc = countryCodeOf(candidate.country ?? undefined);
  if (cc) {
    const value = document.createElement("span");
    value.className = "sdr-find-field-value";
    value.appendChild(makeCountryFlag(cc));
    value.appendChild(
      document.createTextNode(regionName(cc, isZh() ? "zh-CN" : "en"))
    );
    fields.appendChild(findField(t("find.country"), value));
  } else if (!emptyVal(candidate.country)) {
    fields.appendChild(
      findFieldText(t("find.country"), String(candidate.country ?? ""))
    );
  }

  if (!emptyVal(candidate.birth_date)) {
    fields.appendChild(
      findFieldText(t("find.birthdate"), String(candidate.birth_date ?? ""))
    );
  }
  if (!emptyVal(candidate.height)) {
    fields.appendChild(
      findFieldText(t("find.height"), `${candidate.height} cm`)
    );
  }
  const measurements = boxMeasurements(candidate as never);
  if (measurements) {
    fields.appendChild(findFieldText(t("find.measurements"), measurements));
  }
  const career = boxCareer(candidate as never);
  if (career) fields.appendChild(findFieldText(t("find.career"), career));
  if ((candidate.aliases || []).length) {
    fields.appendChild(
      findFieldText(t("find.aliases"), (candidate.aliases || []).join(" / "))
    );
  }
  if (!emptyVal(candidate.disambiguation)) {
    fields.appendChild(
      findFieldText(
        t("find.disambiguation"),
        String(candidate.disambiguation ?? "")
      )
    );
  }

  const urls = boxUrls(candidate as never);
  if (urls.length) {
    const value = document.createElement("span");
    value.className = "sdr-find-field-value sdr-find-links";
    for (const url of urls.slice(0, 3)) {
      const anchor = document.createElement("a");
      anchor.className = "sdr-find-link";
      anchor.href = url;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.textContent = urlHost(url);
      anchor.title = url;
      anchor.onclick = (event) => event.stopPropagation();
      value.appendChild(anchor);
    }
    if (urls.length > 3)
      value.appendChild(makeFindBadge(`+${urls.length - 3}`));
    fields.appendChild(findField(t("find.externalLinks"), value));
  }

  if (!emptyVal(candidate.scene_count)) {
    const value = document.createElement("span");
    value.className = "sdr-find-field-value";
    value.appendChild(makeFindBadge(String(candidate.scene_count)));
    fields.appendChild(findField(t("find.sceneCount"), value));
  }

  column.appendChild(fields);

  // ── Row feedback (after an action) ──
  const message = rowMessage(key);
  if (message) {
    const element = document.createElement("div");
    element.className =
      "sdr-find-rowmsg" +
      (message.kind === "error" ? " sdr-find-rowmsg--error" : "");
    element.textContent = message.text ?? "";
    column.appendChild(element);
  }

  // ── Actions: source link / Link (append) / Overwrite (replace) ──
  const actions = document.createElement("div");
  actions.className = "sdr-find-actions";
  const busy = _state.findBusyKey === key;

  const openButton = appendExtIcon(
    makePanelBtn(result.boxName, "secondary", "md")
  );
  openButton.title = t("find.openOnSource");
  openButton.disabled = busy;
  openButton.onclick = (event) => {
    event.stopPropagation();
    window.open(
      `${new URL(result.box.endpoint).origin}/performers/${candidate.id}`,
      "_blank",
      "noopener,noreferrer"
    );
  };
  actions.appendChild(openButton);

  const linkButton = makePanelBtn(t("find.link"), "primary", "md");
  linkButton.title = t("find.link.title");
  linkButton.disabled = busy;
  linkButton.onclick = (event) => {
    event.stopPropagation();
    runFindAction(result, "link", linkButton);
  };
  actions.appendChild(linkButton);

  const overwriteButton = makePanelBtn(t("find.overwrite"), "accent", "md");
  overwriteButton.title = t("find.overwrite.title");
  overwriteButton.disabled = busy;
  overwriteButton.onclick = (event) => {
    event.stopPropagation();
    armConfirm(
      overwriteButton,
      t("find.overwrite"),
      t("find.confirmOverwrite"),
      () => {
        runFindAction(result, "overwrite", overwriteButton);
      }
    );
  };
  actions.appendChild(overwriteButton);

  if (busy) {
    const spinner = document.createElement("div");
    spinner.className = "sdr-spinner sdr-spinner-sm";
    actions.appendChild(spinner);
  }

  column.appendChild(actions);
  detail.appendChild(column);
  return detail;
}

type ArmedButton = HTMLButtonElement & {
  _sdrArmTimer?: ReturnType<typeof setTimeout>;
};

/** Red two-step confirm, same pattern as "Add to Library". */
function armConfirm(
  button: HTMLButtonElement,
  labelIdle: string,
  labelArmed: string,
  run: () => void
): void {
  const armed = button as ArmedButton;
  if (button.getAttribute("data-sdr-armed") !== "1") {
    button.setAttribute("data-sdr-armed", "1");
    button.classList.add("sdr-btn-danger");
    button.textContent = labelArmed;
    clearTimeout(armed._sdrArmTimer);
    armed._sdrArmTimer = setTimeout(() => {
      if (!button.isConnected) return;
      button.removeAttribute("data-sdr-armed");
      button.classList.remove("sdr-btn-danger");
      button.textContent = labelIdle;
    }, 4000);
    return;
  }
  clearTimeout(armed._sdrArmTimer);
  button.removeAttribute("data-sdr-armed");
  button.classList.remove("sdr-btn-danger");
  run();
}

// ─── Actions ──────────────────────────────────────────────────────────────

function runFindAction(
  result: FindResult,
  mode: "link" | "overwrite",
  button: HTMLButtonElement
): void {
  const key = findRowKey(result);
  if (_state.findBusyKey) return;
  _state.findBusyKey = key;
  delete _state.findRowMsg[key];
  button.disabled = true;
  button.textContent = t("find.writing");

  const candidate = result.candidate;
  const performerId = _state.performerId;
  if (!performerId) return;

  loadLocalPerformerFull(performerId)
    .then((local) => {
      if (!local) throw new Error(t("tab.error.performerNotFound"));

      const input: Record<string, unknown> = { id: performerId };
      input.stash_ids = mergeStashIds(
        local.stash_ids,
        result.box.endpoint,
        candidate.id
      );

      if (mode === "overwrite") {
        // Source is authoritative: aliases and urls replaced wholesale, image
        // replaced unless the source has none.
        input.alias_list = dedupeStrings(
          [candidate.name ?? ""].concat(candidate.aliases ?? [])
        );
        input.urls = boxUrls(candidate as never);
        const selected = selectedImageUrl(result);
        if (selected) input.image = selected;
      } else {
        // Append-only: aliases/urls merged and deduped, blanks filled, image
        // only when the local performer has none.
        input.alias_list = dedupeStrings(
          (local.alias_list ?? [])
            .concat([candidate.name ?? ""])
            .concat(candidate.aliases ?? [])
        );
        input.urls = dedupeStrings(
          (local.urls ?? []).concat(boxUrls(candidate as never))
        );
        if (!hasCustomImage(local)) {
          const selected = selectedImageUrl(result);
          if (selected) input.image = selected;
        }
      }

      const details = buildPerfDetailInput(
        local,
        candidate as never,
        mode === "overwrite"
      );
      for (const [field, value] of Object.entries(details)) {
        input[field] = value;
      }

      return callGQL(PERF_UPDATE_MUTATION, { input }).then(() => ({
        details,
      }));
    })
    .then(({ details }) => {
      // Optimistic local update so the row badge flips to "linked" at once.
      _state.performerStashIds = mergeStashIds(
        _state.performerStashIds,
        result.box.endpoint,
        candidate.id
      ) as PerformerStashId[];
      _state.findBusyKey = "";
      const filled = Object.keys(details).length;
      _state.findRowMsg[key] = {
        kind: "ok",
        text:
          mode === "overwrite"
            ? t("find.overwritten", { count: filled })
            : t("find.linkedOk", { count: filled }),
      };
      renderTabContent();
      setTimeout(loadMissingScenes, 900);
    })
    .catch((error: unknown) => {
      _state.findBusyKey = "";
      _state.findRowMsg[key] = {
        kind: "error",
        text:
          t("find.writeFailed") +
          (error instanceof Error ? error.message : String(error)),
      };
      renderTabContent();
    });
}

function runFindPerformer(term: string): void {
  const configured = (_state.allBoxes || []).length
    ? _state.allBoxes
    : _state.queryBoxes;
  const boxes = (configured || []).filter((box) => box?.endpoint);
  if (boxes.length === 0) {
    _state.findState = "fail";
    _state.findMessage = t("find.noSource");
    renderTabContent();
    return;
  }

  const results: FindResult[] = [];
  const failures: FindFailure[] = [];
  const jobs = boxes.map((box) =>
    boxRateLimiter
      .submit(() =>
        callBoxGQL<{ searchPerformer?: FindCandidate[] }>(
          box.endpoint,
          box.api_key ?? box.apiKey ?? "",
          SEARCH_PERFORMER_QUERY,
          { term },
          12_000
        )
      )
      .then((data) => {
        for (const candidate of data?.searchPerformer ?? []) {
          if (!candidate || candidate.deleted) continue;
          results.push({
            box,
            boxName: sourceLabel(box),
            candidate,
          });
        }
      })
      .catch((error: unknown) => {
        failures.push({
          name: sourceLabel(box),
          kind: (error as { sdrKind?: string } | null)?.sdrKind ?? "unknown",
        });
      })
  );

  Promise.all(jobs).then(() => {
    const normalized = normalizedName(term);
    results.sort((left, right) => {
      const l =
        normalizedName(left.candidate.name ?? "") === normalized ? 0 : 1;
      const r =
        normalizedName(right.candidate.name ?? "") === normalized ? 0 : 1;
      if (l !== r) return l - r;
      return String(left.candidate.name || "").localeCompare(
        String(right.candidate.name || "")
      );
    });
    _state.findResults = results;
    _state.findFailures = failures;
    if (results.length) {
      _state.findState = "done";
    } else if (failures.length === boxes.length) {
      _state.findState = "fail";
      _state.findMessage = failures
        .map((failure) => `${failure.name} ${boxErrText(failure.kind)}`)
        .join(t("find.separator"));
    } else {
      _state.findState = "empty";
    }
    renderTabContent();
  });
}

const SEARCH_PERFORMER_QUERY =
  "query($term:String!){searchPerformer(term:$term){id name disambiguation aliases deleted " +
  "gender country birth_date death_date urls{url} images{url} height cup_size band_size waist_size hip_size " +
  "career_start_year career_end_year ethnicity hair_color eye_color tattoos{location description} " +
  "piercings{location description} scene_count}}";

// ─── Edit-panel watch ─────────────────────────────────────────────────────

/**
 * The native edit overlay is the manual path: open it and poll until an ID
 * shows up, then re-query instead of asking the user to come back.
 */
export function openPerformerEditor(): void {
  const button =
    document.querySelector<HTMLElement>(".detail-header button.edit") ||
    document.querySelector<HTMLElement>("button.edit.btn-primary") ||
    document.querySelector<HTMLElement>("a[href$='/edit']");
  if (!button) {
    _state.editWatchMissing = true;
    renderTabContent();
    return;
  }
  _state.editWatchMissing = false;
  button.click();
  _state.editWatching = true;
  startEditWatch();
  renderTabContent();
}

function startEditWatch(): void {
  stopEditWatch();
  let ticks = 0;
  let seenOpen = false;
  _state._editTimer = setInterval(() => {
    ticks++;
    const performerId = _state.performerId;
    if (ticks > 90 || !performerId || !isPerformerPath(window.location)) {
      stopEditWatch();
      _state.editWatching = false;
      if (isPerformerPath(window.location)) renderTabContent();
      return;
    }
    const editing =
      !!document.querySelector(".detail-header.edit") ||
      !!document.querySelector(".modal.show");
    if (editing) seenOpen = true;
    loadLocalPerformer(performerId)
      .then((performer) => {
        if (performer) {
          _state.performerStashIds = (performer.stash_ids ?? []).map(
            (link) => ({
              endpoint: String(link.endpoint ?? ""),
              stash_id: String(link.stash_id ?? ""),
            })
          );
          const linked = (_state.allBoxes || []).some((box) =>
            (_state.performerStashIds || []).some(
              (link) =>
                link.endpoint &&
                link.stash_id &&
                link.endpoint.toLowerCase() === box.endpoint.toLowerCase()
            )
          );
          if (linked) {
            stopEditWatch();
            _state.editWatching = false;
            void loadMissingScenes();
            return;
          }
        }
        // Overlay closed without an ID → stop instead of nagging for 3 minutes.
        if (seenOpen && !editing) {
          stopEditWatch();
          _state.editWatching = false;
          renderTabContent();
        }
      })
      .catch(() => {
        // Transient read failure — keep polling.
      });
  }, 2000);
}

export function stopEditWatch(): void {
  if (_state._editTimer) {
    clearInterval(_state._editTimer);
    _state._editTimer = null;
  }
}

// ─── Ignored performer ────────────────────────────────────────────────────

/**
 * The performer itself is ignored → the whole tab is replaced by a notice and
 * a restore button. Filtering only the results would look like "no scenes".
 */
export function ignoredPerformerHit(
  stashIds: Array<{
    endpoint?: string | null;
    stash_id?: string | number | null;
  }>
): IgnoredPerformerHit | null {
  const records = dpIgnore.performers();
  for (const link of stashIds || []) {
    if (!link?.endpoint || !link.stash_id) continue;
    const key = dpIgnore.key(String(link.endpoint), String(link.stash_id));
    const record = records[key];
    if (record) {
      return {
        key,
        rec: record,
        endpoint: link.endpoint,
        stashId: link.stash_id,
      };
    }
  }
  return null;
}

export function buildIgnoredPerformerPane(
  hit: IgnoredPerformerHit
): HTMLElement {
  const panel = document.createElement("div");
  panel.className = "sdr-panel sdr-panel--warn";
  const head = document.createElement("div");
  head.className = "sdr-panel-head";
  head.appendChild(panelIcon("warn"));
  const title = document.createElement("div");
  title.className = "sdr-panel-title";
  title.textContent = t("find.ignored.title");
  head.appendChild(title);
  panel.appendChild(head);

  const body = document.createElement("div");
  body.className = "sdr-panel-body";
  body.appendChild(panelDesc(t("find.ignored.desc")));
  panel.appendChild(body);

  const actions = document.createElement("div");
  actions.className = "sdr-actions";
  const button = makePanelBtn(t("find.ignored.restore"), "primary");
  button.onclick = () => {
    const result = dpIgnore.remove("performers", hit.key);
    if (!result.ok) {
      handlers?.toast(t("find.ignored.restoreFailed"), { duration: 6000 });
      return;
    }
    try {
      window.dispatchEvent(new CustomEvent("sdr:ignore-changed"));
    } catch {
      // The event is a nicety; the rescan below is what matters.
    }
    _state.cachedMissing = [];
    _state.allLoaded = false;
    _state.currentPage = 1;
    loadAndRender(_state.perPage);
  };
  actions.appendChild(button);
  panel.appendChild(actions);
  return panel;
}
