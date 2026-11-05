/**
 * "Look them up on the source": the logic behind the inline lookup.
 *
 * The markup is React (`ui/find-block.tsx`); this module owns the state
 * transitions and the two mutations:
 *
 * - search every configured box by name, because the same person can be on
 *   several and one profile is not the whole picture;
 * - link (append) or overwrite (source wins) the local performer from a chosen
 *   result;
 * - watch the native edit panel so a manually written ID triggers a re-query.
 */
import { callBoxGQL } from "@/api/boxes";
import { callGQL } from "@/api/stash";
import {
  boxUrls,
  buildPerfDetailInput,
  mergeStashIds,
} from "@/data/performer-fields";
import { boxErrText } from "@/lib/errors";
import { dedupeStrings, normalizedName } from "@/lib/format";
import { t } from "@/lib/i18n";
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
  /** Repaint the tab (main.ts: renderTabContent). */
  render(): void;
}

let handlers: FindHandlers | null = null;

export function setFindHandlers(next: FindHandlers): void {
  handlers = next;
}

function render(): void {
  handlers?.render();
}

/** The renderer for the React components (after a local state change). */
export function requestFindRender(): void {
  render();
}

export function sourceLabel(box: StashBox): string {
  return brandNameForEndpoint(box.endpoint, box.name || box.endpoint);
}

export function findResults(): FindResult[] {
  return _state.findResults as FindResult[];
}

export function rowMessage(
  key: string
): { kind?: string; text?: string } | undefined {
  return _state.findRowMsg[key] as { kind?: string; text?: string } | undefined;
}

/** Accordion key: one expanded result at a time. */
export function findRowKey(result: FindResult): string {
  return `${String(result.box.endpoint).toLowerCase()}:${String(
    result.candidate.id
  )}`;
}

/** The local performer's stash_id for this box ("" when not linked to it). */
export function localStashIdForBox(result: FindResult): string {
  const hit = (_state.performerStashIds || []).find(
    (link) =>
      link.endpoint &&
      result.box.endpoint &&
      String(link.endpoint).toLowerCase() ===
        String(result.box.endpoint).toLowerCase()
  );
  return hit ? String(hit.stash_id || "") : "";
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

export function toggleFind(): void {
  _state.findOpen = !_state.findOpen;
  if (!_state.findOpen) {
    _state.findState = "idle";
    _state.findMessage = "";
    _state.findExpandedKey = "";
  }
  render();
}

// ─── Search ───────────────────────────────────────────────────────────────

export function runFindPerformer(term: string): void {
  _state.findTerm = term;
  _state.findState = "loading";
  _state.findMessage = "";
  render();

  const configured = (_state.allBoxes || []).length
    ? _state.allBoxes
    : _state.queryBoxes;
  const boxes = (configured || []).filter((box) => box?.endpoint);
  if (boxes.length === 0) {
    _state.findState = "fail";
    _state.findMessage = t("find.noSource");
    render();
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
          results.push({ box, boxName: sourceLabel(box), candidate });
        }
      })
      .catch((error: unknown) => {
        failures.push({
          name: sourceLabel(box),
          kind: (error as { sdrKind?: string } | null)?.sdrKind ?? "unknown",
        });
      })
  );

  void Promise.all(jobs).then(() => {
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
    render();
  });
}

const SEARCH_PERFORMER_QUERY =
  "query($term:String!){searchPerformer(term:$term){id name disambiguation aliases deleted " +
  "gender country birth_date death_date urls{url} images{url} height cup_size band_size waist_size hip_size " +
  "career_start_year career_end_year ethnicity hair_color eye_color tattoos{location description} " +
  "piercings{location description} scene_count}}";

// ─── Link / overwrite ─────────────────────────────────────────────────────

export function runFindAction(
  result: FindResult,
  mode: "link" | "overwrite"
): void {
  const key = findRowKey(result);
  if (_state.findBusyKey) return;
  const performerId = _state.performerId;
  if (!performerId) return;

  _state.findBusyKey = key;
  delete _state.findRowMsg[key];
  render();

  const candidate = result.candidate;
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

      return callGQL(PERF_UPDATE_MUTATION, { input }).then(() => ({ details }));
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
      render();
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
      render();
    });
}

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
    render();
    return;
  }
  _state.editWatchMissing = false;
  button.click();
  _state.editWatching = true;
  startEditWatch();
  render();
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
      if (isPerformerPath(window.location)) render();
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
          render();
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

export function restoreIgnoredPerformer(hit: IgnoredPerformerHit): void {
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
}
