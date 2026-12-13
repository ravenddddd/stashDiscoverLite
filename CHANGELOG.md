# Changelog

All notable changes to this project are documented here. The format is based
on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - 2026-12-13

### Added

- The performer page has a Hot tab, after Co-starred: the stored trending
  ranking narrowed to the performer, in rank order. The tab's sort menu
  offers that order ("Ranking"), and the page gives the previous sort back
  when another tab is selected.

### Changed

- A performer card opens the entity tab its count came from: the subscription
  list opens Recent, a co-starred card opens Co-starred, and the cached list
  opens Cached.

## [1.0.1] - 2026-12-15

### Changed

- All Discover labels in the plugin UI have been renamed to DiscoverLite.
- The interface language setting now also applies to terms the plugin borrows
  from Stash.
- Some settings labels and hints have been clarified, and the favourites
  import has been moved to the subscription sync section.
- The plugin data directory, database file and backup snapshots are now
  created with owner-only permissions where supported.

### Fixed

- Database operations are now safer and faster: concurrent writes and schema
  repairs no longer cause data loss, reads remain consistent and responsive,
  and restores and maintenance block conflicting plugin activity.
- Catalog data storage is now more complete and accurate for entity links,
  tags, URLs and studio attribution, while numeric filters handle zero and
  missing values consistently.
- Security and background processing have been strengthened: image and
  restore paths are restricted, while scans, streams and filters handle
  failures more reliably.
- Source search now excludes scenes associated with ignored performers,
  studios or tags.
- The Whisparr connection check now verifies each path mapping with a marker
  probe.
- The settings UI layout has been improved to reduce misalignment and
  accommodate long labels and narrow layouts.

## [1.0.0] - 2026-12-13

### Added

- The first public release. A fork of k6cc's stashDiscover, installed as its
  own plugin with a UI matched to Stash's own pages.
- **Discover.** Subscribe to performers, studios and tags to follow their
  recent releases. Browse the source's newest and trending scenes, search for
  a specific one, or open the Discover tab on an entity page to walk its full
  filmography. The Discover page holds the Overview, Scenes, Performers and
  Downloads views, and every list uses Stash's own filtering and sorting.
- **Scene dialog.** The full box record for a missing scene, with performers,
  studios and tags linking to their own pages. Mark it as wanted or ignored,
  browse its shots and trailer through a configurable scraper chain, search a
  chosen indexer and download through the chosen downloader, or send a StashDB
  scene to Whisparr.
- **Downloads.** A ledger of every pushed release, from download to import. A
  finished file can be scanned into Stash automatically, with optional
  generation, and missing metadata filled from the stash-box.
- **Settings.** Manage stash-box sources, the indexer, downloader and
  Whisparr connections, the sync schedule, cache limits and the scraper chain.
  Database tools back up, restore or clear the plugin's data, and clear its
  custom fields from Stash.
- **Languages.** English, Simplified Chinese, Traditional Chinese and
  Japanese, following Stash's interface language.
