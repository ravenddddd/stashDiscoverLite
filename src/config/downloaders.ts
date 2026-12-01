/**
 * The downloader providers, one capability descriptor each.
 *
 * The backend has the same table (`backend/services/downloader/specs.py`):
 * the id, the settings keys, how a push is placed, what the free labels are
 * called, which optional calls the client answers, whether a hashless push is
 * claimed by a tag, and how a stopped torrent reads. The settings page, the
 * status row, the policy editor and the downloads list read this instead of
 * spelling "qbittorrent" or "transmission" at each call site.
 */
import type { SettingKey } from "./settings-registry";

export interface DownloaderSpec {
  id: string;
  name: string;
  urlKey: SettingKey;
  userKey: SettingKey;
  passKey: SettingKey;
  importFromKey: SettingKey;
  importToKey: SettingKey;
  /** Where a push is placed: a category, or a directory with a per-scene folder. */
  location: "category" | "directory";
  /** What the free labels are called on the client. */
  labelField: "tags" | "labels";
  caps: {
    sequential: boolean;
    firstLast: boolean;
    categories: boolean;
    listDirectory: boolean;
    removeTags: boolean;
  };
  /** A hashless push is claimed by a tag; the client's add always names it otherwise. */
  claimsByTag: boolean;
  /** The word a paused row carries until the next poll answers. */
  pausedState: string;
  /** Whether a client state means the torrent is stopped. */
  stopped(state: string): boolean;
}

const QBITTORRENT: DownloaderSpec = {
  id: "qbittorrent",
  name: "qBittorrent",
  urlKey: "qbittorrentUrl",
  userKey: "qbittorrentUsername",
  passKey: "qbittorrentPassword",
  importFromKey: "qbittorrentImportFrom",
  importToKey: "qbittorrentImportTo",
  location: "category",
  labelField: "tags",
  caps: {
    sequential: true,
    firstLast: true,
    categories: true,
    listDirectory: true,
    removeTags: true,
  },
  claimsByTag: true,
  pausedState: "paused",
  stopped: (state) => /^(paused|stopped)/i.test(String(state || "")),
};

const TRANSMISSION: DownloaderSpec = {
  id: "transmission",
  name: "Transmission",
  urlKey: "transmissionUrl",
  userKey: "transmissionUsername",
  passKey: "transmissionPassword",
  importFromKey: "transmissionImportFrom",
  importToKey: "transmissionImportTo",
  location: "directory",
  labelField: "labels",
  caps: {
    sequential: true,
    firstLast: false,
    categories: false,
    listDirectory: false,
    removeTags: false,
  },
  claimsByTag: false,
  pausedState: "0",
  stopped: (state) => String(state || "").trim() === "0",
};

export const DOWNLOADER_SPECS: readonly DownloaderSpec[] = [
  QBITTORRENT,
  TRANSMISSION,
];

export const DOWNLOADER_IDS: readonly string[] = DOWNLOADER_SPECS.map(
  (spec) => spec.id
);

export function downloaderSpec(id: unknown): DownloaderSpec | undefined {
  const key = String(id ?? "")
    .trim()
    .toLowerCase();
  return DOWNLOADER_SPECS.find((spec) => spec.id === key);
}

export function downloaderName(id: string): string {
  return downloaderSpec(id)?.name ?? id;
}

/** The provider's settings keys; an unknown id has none. */
export function downloaderKeys(id: string):
  | {
      url: SettingKey;
      user: SettingKey;
      pass: SettingKey;
      importFrom: SettingKey;
      importTo: SettingKey;
    }
  | undefined {
  const spec = downloaderSpec(id);
  if (!spec) return undefined;
  return {
    url: spec.urlKey,
    user: spec.userKey,
    pass: spec.passKey,
    importFrom: spec.importFromKey,
    importTo: spec.importToKey,
  };
}
