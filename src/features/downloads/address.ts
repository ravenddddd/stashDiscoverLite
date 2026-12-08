/**
 * The downloads list's address: search, source, status groups, sort, page.
 *
 * These params belong to the downloads view only. They are read when the view
 * mounts and rewritten with `replaceState` on every change, so the address is
 * shareable and survives a reload without adding history entries. Leaving the
 * view drops them, which is what the Discover address does for its own views.
 */
import { isDownloadGroup, type DownloadGroup } from "./status-groups";

export type DownloadSort = "date" | "title" | "status";

export interface DownloadParams {
  q: string;
  source: string;
  downloader: string;
  statuses: DownloadGroup[];
  sort: DownloadSort;
  dir: "asc" | "desc";
  page: number;
  per: number;
}

export const DEFAULT_PAGE_SIZE = 40;

/** The backend slices at most this many rows; the control cannot ask for more. */
export const MAX_PAGE_SIZE = 1000;

const KEYS = [
  "q",
  "source",
  "downloader",
  "status",
  "sort",
  "dir",
  "page",
  "per",
] as const;

export function defaultDirFor(sort: DownloadSort): "asc" | "desc" {
  return sort === "date" ? "desc" : "asc";
}

function intParam(raw: string | null, fallback: number, max: number): number {
  const value = Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(value, max);
}

export function readDownloadParams(search: string): DownloadParams {
  const params = new URLSearchParams(String(search || ""));
  const sortRaw = String(params.get("sort") || "");
  const sort: DownloadSort =
    sortRaw === "title" || sortRaw === "status" ? sortRaw : "date";
  const dirRaw = String(params.get("dir") || "");
  const dir =
    dirRaw === "asc" || dirRaw === "desc" ? dirRaw : defaultDirFor(sort);
  const statuses = String(params.get("status") || "")
    .split(",")
    .map((value) => value.trim())
    .filter(isDownloadGroup);
  return {
    q: String(params.get("q") || ""),
    source: String(params.get("source") || ""),
    downloader: String(params.get("downloader") || ""),
    statuses: [...new Set(statuses)],
    sort,
    dir,
    page: intParam(params.get("page"), 1, 100000),
    per: intParam(params.get("per"), DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE),
  };
}

function queryString(params: DownloadParams): string {
  const search = new URLSearchParams();
  if (params.q) search.set("q", params.q);
  if (params.source) search.set("source", params.source);
  if (params.downloader) search.set("downloader", params.downloader);
  if (params.statuses.length) search.set("status", params.statuses.join(","));
  if (params.sort !== "date") search.set("sort", params.sort);
  if (params.dir !== defaultDirFor(params.sort)) search.set("dir", params.dir);
  if (params.page > 1) search.set("page", String(params.page));
  if (params.per !== DEFAULT_PAGE_SIZE) search.set("per", String(params.per));
  return search.toString();
}

export function writeDownloadParams(params: DownloadParams): void {
  try {
    const url = new URL(window.location.href);
    for (const key of KEYS) url.searchParams.delete(key);
    const query = queryString(params);
    url.search = query ? `?${query}` : "";
    window.history.replaceState(window.history.state, "", url.toString());
  } catch {
    // A host without history (or a sandboxed test) keeps its parameters in
    // the component state, which is the source the page renders from.
  }
}
