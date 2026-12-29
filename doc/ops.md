# Operations

Every call the page can make, with where the handler lives. The registries are
`backend/ops/store.py` for store ops, `backend/entry/main.py` for modes and
`backend/ops/tasks.py` for tasks; `tests/python/test_registry.py` fails when a
literal the frontend sends is not registered, when a registry entry is missing
from a table here, and when a documented handler differs from the registry.

## Modes

| Mode | Handler | What it does |
|---|---|---|
| `caps` | `backend.ops.jackett_ops.caps` | Jackett's capability answer: the category union the picker offers for the selected sites. |
| `download_action` | `backend.ops.downloads_action.run` | Pause, resume or remove one tracked torrent through its provider. |
| `image` | `backend.entry.main._store` | The same registry as `store`; the image-caching calls in `src/api/media.ts` ask through this name. |
| `indexers` | `backend.ops.jackett_ops.indexers` | The sites the search panel can offer before a first search. |
| `path_probe` | `backend.ops.path_probe.run` | Map one path between the downloader's view and Stash's, for the import dialog. |
| `push_download` | `backend.ops.push.run` | Hand one torrent (magnet or .torrent URL) to the downloader and write its ledger row. |
| `push_whisparr` | `backend.ops.whisparr.push` | Hand one StashDB scene to Whisparr and write its ledger row. |
| `search` | `backend.ops.search.run` | One indexer search: merged, deduped results for the search panel. |
| `store` | `backend.entry.main._store` | The op registry below (`backend.ops.store.OPS`). |
| `task` | `backend.ops.tasks.run` | Run one Stash task from the Tasks table. |
| `test_downloader` | `backend.ops.diagnostics.downloader_check` | Try one downloader configuration; the payload may name a provider, else the saved one. |
| `test_indexer` | `backend.ops.diagnostics.indexer_check` | Try one indexer configuration; the payload may name a provider, else the saved one. |
| `test_whisparr` | `backend.ops.whisparr.test` | Try the configured Whisparr: reachability, root folders, path mapping and, for mappings whose `probe` is not false, a marker probe that each mapping names the same folder on both sides; every failing mapping is reported. |
| `whisparr_action` | `backend.ops.whisparr.action` | Cancel, retry or remove one Whisparr row. |

## Store operations

| Op | Handler | What it does |
|---|---|---|
| `backup.cleanup` | `backend.ops.backup.cleanup` | Delete the snapshot a download token points at; an unknown token is a no-op. Also sweeps stale snapshots. |
| `backup.create` | `backend.ops.backup.create` | Snapshot the database into `assets/` and answer the URL to download it; sweeps stale snapshots first. |
| `backup.export` | `backend.ops.backup.export` | Write a snapshot straight into Stash's backup directory; no browser involved; sweeps stale snapshots first. |
| `backup.list` | `backend.ops.backup.list_snapshots` | The snapshots in Stash's backup directory, each with its version and whether this build can take it; sweeps stale downloaded snapshots through `backup.target`. |
| `backup.restore` | `backend.ops.backup.restore` | Replace the database with one snapshot (the database marker refuses calls that start later, workers stopped, job queue re-read, online backup API, cache orphans swept; a write already in flight can still be lost). |
| `backup.target` | `backend.ops.backup.target` | Stash's backup directory (configured, else beside its database), or why it cannot be resolved; also sweeps stale snapshots. |
| `box.profile` | `backend.ops.box_profile.profile` | One performer's full profile, fetched when its page opens. |
| `box.refresh_scene` | `backend.ops.box_scene.refresh_scene` | Re-read one scene from its source, store it, and return its card row. |
| `box.studio` | `backend.ops.box_profile.studio` | One studio's full record, fetched when its page opens. |
| `box.tag` | `backend.ops.box_profile.tag` | One tag's full record, fetched when its page opens. |
| `catalog.entities` | `backend.ops.store.catalog_entities` | `catalog.entities`, with the subscription slice resolved when asked. |
| `catalog.latest` | `backend.ops.streams.latest` | Re-read one entity's head now, taking the TTL refresh's walk; answers `locked` while a full `Scan` holds the stream. |
| `catalog.scene` | `backend.ops.store.catalog_scene` | One scene with everything the dialog shows, plus the library's own cover for an owned row. |
| `catalog.scenes` | `backend.ops.store.catalog_scenes` | `catalog.scenes`, reconciled first when the read is "missing" only. |
| `catalog.search` | `backend.ops.source_search.run` | One `queryScenes` search by `code` or `title`: ask the source once, keep the window and answer the first page; filters, sorts and page turns then read the window locally. |
| `catalog.stream` | `backend.ops.streams.stream` | Read one source list slice on demand: fetch the pages it needs, store them and answer from the catalog; `quick` reads stored rows only. |
| `db.clear` | `backend.ops.maintenance.clear` | Delete one kind of data: images, shots, trailers, one source's catalog, or everything (`confirm: RESET`). Takes the database marker and refuses a running crawl; a full clear also stops the workers. A write already in flight can still land. |
| `db.maintenance` | `backend.ops.maintenance.maintenance` | Compact the database file with `VACUUM` and fold the WAL back; that is the one action the page offers. Takes the marker, stops the workers and refuses a running crawl; a write already in flight can still land. |
| `db.stats` | `backend.ops.maintenance.stats` | The database file: its pages, free pages and health. |
| `decisions.clear` | `backend.store.decisions.clear_op` | Remove one wanted or hidden decision. |
| `decisions.list` | `backend.store.decisions.list_op` | Every decision, optionally one kind, oldest first. |
| `decisions.set` | `backend.store.decisions.set_op` | Record wanted or hidden for one key; the other kind is removed. |
| `downloader.categories` | `backend.ops.push.categories` | The provider's categories (name and save path) and default path, for the policy editor. |
| `downloads.clear` | `backend.ops.downloads.clear_row` | Remove one ledger row; refused while it is importing. |
| `downloads.files` | `backend.ops.downloads.list_files` | The videos a row can pick from, for the manual import dialog. |
| `downloads.import_now` | `backend.ops.downloads.import_now` | Queues one row for the heartbeat's import pass. |
| `downloads.list` | `backend.ops.downloads.list_rows` | The ledger, filtered, sorted and paged in the backend. |
| `downloads.pick_file` | `backend.ops.downloads.pick_file` | Records the reader's file and queues the import for it. |
| `downloads.refresh` | `backend.ops.downloads.refresh_row` | Runs the catch-up steps on a row that is already imported. |
| `entities.list` | `backend.ops.entities.list_states` | The subscription and ignore states on record, refreshed first when Stash can be read. |
| `entity.import` | `backend.services.importer.import_entity` | Find one source entity by link, name or alias, then link a name match or create the record, with a studio's parent first. |
| `image.ensure` | `backend.store.cache.images.ensure` | Localize the images a batch of stored rows names (cover, performer, studio, scene image, site icon); `missing: true` works the prefetch backlog. |
| `media.daemon` | `backend.ops.daemons.media_action` | The media worker: no setting gates it, so `ensure` always starts; status, start and stop are direct. |
| `performers.linked` | `backend.ops.performers.linked` | Every library performer's source links, with the record's state and card fields, from one host read. |
| `performers.list` | `backend.ops.performers.list_performers` | One page of one performers list, aggregated over stored scenes: `local`, `co`, `hot`, `cached` or one `row` by id. |
| `performers.scenes` | `backend.ops.performers.performer_scenes` | One performer's missing scenes that a followed performer also appears in. |
| `scrapers.check` | `backend.ops.scrapers.check_rules` | Reach each media host from the Stash host, one HEAD apiece. |
| `scrapers.list` | `backend.ops.scrapers.list_rules` | The ordered rules with their media, policy, hosts and probe URL. |
| `shots.cache` | `backend.store.cache.shot_cache.ensure` | Localize a scene's stored shots; takes `(endpoint, scene_id)` and answers `{files, errors, evicted}`. |
| `shots.fetch` | `backend.store.shots.fetch` | The page's shot answer for one scene: JSON URL, URLs, route, cache policy and trailer. |
| `sources.list` | `backend.ops.source_list.list_sources` | Every configured box: name, order, enabled and the probe's verdict; never an API key. |
| `stats.box` | `backend.ops.stats.box_stats` | One selected range's summary, breakdowns and bars; the bucket unit follows the span. |
| `stats.images` | `backend.ops.stats.image_stats` | The image cache ledger as the settings page draws it. |
| `stats.media` | `backend.ops.stats.media_stats` | The shot and trailer pools, side by side. |
| `subscriptions.counts` | `backend.ops.store.subscription_counts` | Subscribed performers, studios and tags per source. |
| `sync.daemon` | `backend.ops.daemons.action` | The sync worker: `ensure` starts it only when the setting asks; start and stop are direct. |
| `sync.status` | `backend.ops.store.sync_status` | The page-open due check: is the subscription feed due? |
| `trailer.ensure` | `backend.store.cache.trailers.ensure` | The cache lookup the carousel polls. |

## Tasks

| Task | Handler | What it does |
|---|---|---|
| `clearfields` | `backend.ops.tasks.clear_fields` | Remove the plugin's custom fields from every record carrying them; `dryRun` decides between the rehearsal and the real run. |
| `request` | `backend.ops.tasks.request` | One stash-box call for a caller outside a Stash job. |
| `scan` | `backend.ops.tasks.scan` | Walk one entity, or every subscribed entity, without a page budget. |
| `sync` | `backend.ops.tasks.sync` | Refresh each due subscription group's recent window. |
| `trailer` | `backend.ops.tasks.trailer` | Fetch one scene's preview into the cache, reporting progress. |

An op's third registry field is what its process needs before the handler
runs: `stash` (the Stash client this process was started with), `scrapers`
(the rule chain loaded once), or nothing.
