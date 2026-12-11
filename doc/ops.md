# Operations

Every call the page can make, with where the handler lives. The registry is
`backend/ops/store.py` for store ops and `backend/entry/main.py` for modes;
`tests/python/test_registry.py` fails when a literal the frontend sends is not
in one of them, and when an op is missing from this file.

## Modes

| Mode | Handler |
|---|---|
| `caps` | `backend.ops.jackett_ops.caps` |
| `download_action` | `backend.ops.downloads_action.run` |
| `image` | `backend/entry/main.py::_store` |
| `indexers` | `backend.ops.jackett_ops.indexers` |
| `path_probe` | `backend.ops.path_probe.run` |
| `push_download` | `backend.ops.push.run` |
| `push_whisparr` | `backend.ops.whisparr.push` |
| `search` | `backend.ops.search.run` |
| `store` | `backend/entry/main.py::_store` |
| `task` | `backend.ops.tasks.run` |
| `test_downloader` | `backend.ops.diagnostics.downloader_check` |
| `test_indexer` | `backend.ops.diagnostics.indexer_check` |
| `test_whisparr` | `backend.ops.whisparr.test` |
| `whisparr_action` | `backend.ops.whisparr.action` |

## Store operations

| Op | Handler | What it does |
|---|---|---|
| `box.profile` | `backend.ops.box_profile.profile` |  |
| `box.refresh_scene` | `backend.ops.box_scene.refresh_scene` | Re-read one scene from its source, store it, and return its card row. |
| `box.studio` | `backend.ops.box_profile.studio` | One studio's full record, fetched when its page opens. |
| `box.tag` | `backend.ops.box_profile.tag` | One tag's full record, fetched when its page opens. |
| `catalog.entities` | `backend/ops/store.py::catalog_entities` | `catalog.entities`, with the subscription slice resolved when asked. |
| `backup.create` | `backend.ops.backup.create` | Snapshot the plugin's SQLite into `assets/` and answer the URL to download it. |
| `backup.cleanup` | `backend.ops.backup.cleanup` | Delete that snapshot once the browser has it. |
| `backup.target` | `backend.ops.backup.target` | Stash's backup directory (configured, else beside its database), or why it cannot be resolved. |
| `backup.export` | `backend.ops.backup.export` | Write the snapshot straight into that directory; no browser involved. |
| `backup.list` | `backend.ops.backup.list_snapshots` | The snapshots in that directory, each with its schema version and whether this build can take it. |
| `backup.restore` | `backend.ops.backup.restore` | Replace the database with one snapshot (workers stopped, online backup API, cache orphans swept). |
| `downloader.categories` | `backend.ops.push.categories` | The provider’s categories (name + save path) and default path, for the download-policy editor. |
| `catalog.latest` | `backend.ops.streams.latest` | Re-read one entity's head now: clears the stream's clock and takes the TTL refresh's walk (pages until one holds a known row). Answers `locked` while a full `Scan` holds the stream. |
| `catalog.scene` | `backend.store.catalog.scene` | One scene with everything the dialog shows, for a catalog-only open. |
| `catalog.scenes` | `backend/ops/store.py::catalog_scenes` | `catalog.scenes`, reconciled first when the read is "missing" only. |
| `catalog.search` | `backend.ops.source_search.run` |  |
| `catalog.stream` | `backend.ops.streams.stream` |  |
| `performers.linked` | `backend.ops.performers.linked` | Every library performer's source links, with the record's state and card fields, from one host read. `endpoints` narrows the links to those sources. The subscription feed groups its scenes by followed performer, and the entity page resolves a source id to its local record, so this answers for every link, not only the subscribed rows. |
| `performers.list` | `backend.ops.performers.list_performers` | One page of one performers list, aggregated over stored scenes: `mode=local` is the subscription feed's performers with new works (and carries `linked`, how many performers the source follows); `mode=co` is the performers who co-star with the followed ones across the cached scenes; `mode=hot` is the stored ranking's performers, in rank order; `mode=cached` counts the performers the stored scenes carry; `mode=row` answers one performer looked up by `id`, for a page addressed at them. Ordered, searched and paged here; nothing is derived in the browser. |
| `performers.scenes` | `backend.ops.performers.performer_scenes` | One performer's missing scenes that a followed performer also appears in, for the performer page's co-starred tab; released/decision/ignored-entity filters answer from `catalog.scenes`. |
| `db.clear` | `backend.ops.maintenance.clear` | `db.clear` — the destructive operations, each with its own scope. |
| `db.maintenance` | `backend.ops.maintenance.maintenance` | `db.maintenance` — optimize, checkpoint or vacuum. |
| `db.stats` | `backend.ops.maintenance.stats` | `db.stats` — the file, its pages and its health. |
| `debug.reset` | `backend/ops/store.py::debug_reset` | Drop every business table and recreate the schema. |
| `decisions.clear` | `backend.store.decisions.clear_op` |  |
| `decisions.list` | `backend.store.decisions.list_op` |  |
| `decisions.set` | `backend.store.decisions.set_op` |  |
| `downloads.clear` | `backend.ops.downloads.clear_row` |  |
| `downloads.files` | `backend.ops.downloads.list_files` | The videos a row can pick from, for the manual import dialog. |
| `downloads.import_now` | `backend.ops.downloads.import_now` | Queues one row for the heartbeat's import pass. |
| `downloads.list` | `backend.ops.downloads.list_rows` |  |
| `downloads.pick_file` | `backend.ops.downloads.pick_file` | Records the reader's file and queues the import for it. |
| `downloads.refresh` | `backend.ops.downloads.refresh_row` | Runs the catch-up steps on a row that is already imported. |
| `entities.excluded` | `backend.ops.entities.excluded` | A performer's stored scenes the ignored performers, studio or tags take out of a list, split by reason. |
| `entities.list` | `backend.ops.entities.list_states` | The states on record, refreshed first when Stash can be read. |
| `entity.import` | `backend.services.importer.import_entity` | The quick import: find the source entity by link, name or alias; link a name match; or create it, with a studio's parent first. |
| `image.ensure` | `backend.store.cache.images.ensure` |  |
| `scrapers.check` | `backend.ops.scrapers.check_rules` | Reach each media host from the Stash host, one HEAD apiece. |
| `scrapers.list` | `backend.ops.scrapers.list_rules` | The ordered rules with their media, policy, hosts and probe URL. |
| `shots.cache` | `backend.store.cache.shot_cache.ensure` | Localizes the URLs; the answer is `{files, errors, evicted}`. |
| `shots.fetch` | `backend.store.shots.fetch` |  |
| `stats.box` | `backend.ops.stats.box_stats` | One selected range's summary, breakdowns and bars; the bucket unit follows the span. |
| `stats.images` | `backend.ops.stats.image_stats` | `stats.images` — the cache ledger as the settings page draws it. |
| `stats.media` | `backend.ops.stats.media_stats` | `stats.media` — the shot and trailer pools, side by side. |
| `subscriptions.counts` | `backend/ops/store.py::subscription_counts` | Subscribed performers, studios and tags per source. |
| `sources.list` | `backend.ops.source_list.list_sources` | The configured boxes with the reader's switches and the capability verdict; never an API key. |
| `media.daemon` | `backend.ops.daemons.media_action` | The media worker: no setting gates it, so `ensure` always starts; status/start/stop are direct. |
| `sync.daemon` | `backend.ops.daemons.action` | `ensure` starts only when the setting asks for it; start/stop are direct. |
| `sync.status` | `backend/ops/store.py::sync_status` | The page-open due check: is the subscription feed due? Reads the interval from `recentRefreshHours`, the same clock as the daemon and `Sync`. |
| `trailer.ensure` | `backend.store.cache.trailers.ensure` | The cache lookup the carousel polls. |

## Tasks

| Task | Handler |
|---|---|
| `clearfields` | `backend/ops/tasks.py::clear_fields` | The dialog's real run and the Tasks page's rehearsal: `dryRun` decides. |
| `request` | `backend/ops/tasks.py::request` | One stash-box call for a caller outside a Stash job. |
| `scan` | `backend/ops/tasks.py::scan` |
| `sync` | `backend/ops/tasks.py::sync` |
| `trailer` | `backend/ops/tasks.py::trailer` |

An op's third registry field is what its process needs before the handler
runs: `stash` (the Stash client this process was started with), `scrapers`
(the rule chain loaded once), or nothing.
