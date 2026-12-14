# Changelog

All notable changes to this project are documented here. The format is based
on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.1] - 2026-12-14

### Fixed

- A full scan could silently drop rows while another plugin process wrote
  beside it: a row's deferred transaction lost its write upgrade with
  "database is locked" and was rolled back. A source page is now one
  `BEGIN IMMEDIATE` transaction, and a page that cannot land fails as a whole
  instead of shrinking.
- A never-profiled performer's backfill clock stopped moving; `updated_at`
  now advances for the rows backfill still has to warm.
- A database that was merely missing a table no longer lost the reader's
  decisions and the download ledger to a rebuild: the missing tables and
  indexes are created in the existing file. A file this version cannot
  complete is refused, not wiped.
- A restored database can no longer point the cache cleanup at a file
  outside the plugin directory: a snapshot whose ledger names an escaping
  path is refused, and a path that leaves `assets/` is never followed.
- The image cache only downloads images the catalog already names: the
  browser sends rows rather than URLs, so a session with Stash access can no
  longer point the plugin at an internal address.
- A stream cursor no longer moves past a page the catalog failed to store:
  the page is retried instead of counted as read, and a sync group records
  its window baseline only when something was stored.
- A Scan no longer removes links to scenes it never read: the walk ends on
  an empty page, not on a short page or an underreported count, and pruning
  waits for that end.
- A stream's stored state is written field by field, so a read's refresh
  clock and a Scan's page cursor cannot overwrite each other from a stale
  snapshot.
- Restoring a snapshot now holds a marker that refuses plugin calls started
  while it runs, and reads Stash's job queue after the resident workers
  stop. A write already in flight when the marker is taken can still be
  replaced by the snapshot.
- VACUUM and the destructive clears take the same marker: other plugin
  calls are refused, a catalog or full clear stops the resident workers,
  and a running crawl blocks the operation. The hidden `debug.reset` op is
  gone; `db.clear all` covers it.
- A catalog read no longer takes the database write lock to drop a missing
  image: it hides the path and leaves the row to the next sync, and checks
  the cache with one directory scan on a page (a few stats for a single
  card) instead of a stat per image.
- The library mirrors no longer rescan Stash's database on every list read:
  a refresh is skipped while Stash's database file (and its WAL) carries the
  stamp of the last successful one, so the several reads a page opens cost
  one scan instead. A change in Stash is still seen by the next read.
- A regex filter now runs in a child process under a ten-second deadline: a
  pattern that would hang the match is stopped and reported as timed out, and
  a pattern over 512 characters is treated as unusable. Scene and performer
  criteria go through the same matcher and length limit.
- Long id lists in filters, criteria and the entity picker no longer risk
  SQLite's bound-parameter limit: a list over 400 ids travels as one JSON
  parameter through `json_each`, and a shuffled read of a whole catalog
  fetches its rows in batches instead of one oversized `VALUES` list.
- A source request's pacing write now waits on the connection's normal busy
  timeout instead of failing after two seconds, and a locked database comes
  back as a `busy` source error. An answer that is already in hand is
  returned even when its row cannot be deleted; the row is pruned later.
- A Scan now prunes only links that existed before its walk started, so a
  link another process adds while the pages are being read is kept for the
  next scan, and the prune no longer commits the caller's transaction.
- A ranking row whose scene is missing (for example a row the page upsert
  rejected) no longer counts toward a trend page or its totals; the stored
  ranking serves only rows that have a card to render.
- The `IS_NULL` and `NOT_NULL` modifiers on the numeric `duration` and
  `tag_count` criteria now treat zero as the missing value instead of testing
  a column that can never be null; the performer `birth_year` and `age`
  criteria report a missing birth date as null rather than zero.
- Entity ids from a source (performers, tags, studios) are now stored
  lowercased, matching the lowercase filter and count lookups; profile rows
  and the tag ids inside `tags_json` follow the same key form.
- A scene with more than 40 tags keeps all of its tag links and names in
  storage so tag filters, counts and the tag picker see every tag; only the
  rendered card and detail tag list stays capped at 40.
- A full studio scan now clears the studio attribution on stored scenes the
  source's studio list no longer returns, matching how performer and tag
  links are pruned.
- A scene row that rolls back no longer leaves its performers marked as
  already written for the rest of the page, so a later scene still stores
  the performer row.
- SQLite connections that only touch the small pacer/result, request-log and
  download-ledger tables (and the resident workers' ticks/imports) take a
  2 MB page-cache budget instead of the 64 MB catalog default; `db.connect`
  accepts an explicit page-cache budget.
- The resident workers now beat a liveness heartbeat every 30 seconds with
  their PID, independent of the work tick; a worker is running only while its
  PID is alive, the heartbeat is fresh and, when recorded, belongs to that
  PID. Stale pid/runtime/control files (the runtime may hold an API key) are
  swept when no starter holds the start lock, and a stop with a reused PID
  returns without waiting.
- Added a `scenes_studio(endpoint, studio_id, release_date DESC)` index so
  studio filters, counts and studio walks no longer scan the whole endpoint;
  it is created in existing databases by the additive schema repair.
- A catalog page write now preloads its scene and studio rows in batched
  queries instead of selecting each row inside the write transaction;
  duplicate ids in one page still fall back to a fresh read.
- The cached performers aggregation groups by performer id only and counts
  joined rows, shrinking its temporary sort key.
- The plugin data directory and database file are created owner-only
  (0700/0600) where the platform supports it, and backup snapshots are 0600.
- A catalog read (list, card or ranking page) now runs its count and rows
  inside one deferred read snapshot, so a concurrent writer cannot make the
  numbers and rows come from different states; WAL readers still do not take
  the write lock.
- A catalog read with no limit (`limit <= 0`) now applies its offset, for
  both ordered and shuffled reads.
- Performer, studio and tag records now clear fields the source explicitly
  sends empty (including empty image lists on profile detail answers) while
  keeping stored values for fields absent from a partial payload, instead of
  never clearing a non-empty stored value.
- Scene URLs past the tenth are now stored and used by the shots verdict,
  shot/trailer/icon lookups and URL filters; only the rendered card and
  detail URL list stays capped at ten.
- Catalog page writes no longer run `PRAGMA optimize` after every page; a
  store operation that changes rows runs it once when its connection closes,
  and Sync and Scan still ANALYZE once at the end of a pass.
- A downloaded database snapshot left behind by a closed tab is now swept by
  every backup operation and by either resident worker, not only by the media
  worker's download tick, so an orphan no longer stays under `assets/` when
  that worker is off or has died.
- A source search now refreshes the ignored-entity mirror on every read and
  passes the same library flags as the list reads, so scenes of ignored
  performers, studios and tags are filtered out even when the search has no
  library criterion.
- The Whisparr connection check now opens the same confirmation dialog as the
  downloader path test and lets a mapping be accepted without the probe when
  Stash cannot write there. The probe writes a marker through Stash and
  requires Whisparr to list it under its root; every failing mapping is named
  by its root and Stash-side path, so several bad mappings are reported
  instead of stopping at a generic failure.

### Changed

- A re-read no longer rewrites rows whose values did not change: scenes,
  studios, performer profiles and the performer/tag links are compared with
  what the store holds and only the difference is written. A repeated scan of
  an unchanged page writes nothing.
- A complete schema is checked without the database write lock, so a read
  does not queue behind a catalog write for its whole duration.
- The database uses a 64 MB page cache and WAL `synchronous=NORMAL`. A crash
  of the plugin process cannot corrupt the file; a crash of the host can lose
  the writes made since the last checkpoint.
- The Discover tab, navigation entry and page title, and the references to
  the page in the entity link and ignored-scene hint, are labelled
  DiscoverLite, so they are not mistaken for stashDiscover's entry when both
  plugins are installed.
- The interface language setting now covers the words the plugin borrows
  from Stash — action words, entity and gender names, detail labels, the sort
  and identify words — so the interface no longer mixes two languages when
  the plugin's language differs from Stash's.
- Settings wording names the scene and performer page default filters (with
  hints that they also affect the overview), labels database backup and import
  as the plugin's database, moves favourites import into the subscription
  sync card, and says that single-entity icons live at the top of the entity
  page and that only scenes in the recent range are synced.

### Fixed

- Settings rows keep their text readable in English: the label keeps at
  least half the row's width, a wider control wraps onto its own line, the
  shot-loading select sizes to its widest option, and the connection-test
  caret is drawn at full contrast.
- The favourites import button keeps its place inside the card, centred like
  the other settings buttons; it was pushed past the card's edge once the
  row grew narrow.
- The source list's Re-check and Add buttons are vertically centred when the
  hint wraps, instead of sitting at the row's top.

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
