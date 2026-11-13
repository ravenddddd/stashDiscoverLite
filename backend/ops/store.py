"""The one op registry.

A handler takes `(conn, payload, plugin_dir)` and returns the object the
frontend receives. Registering them in a dict rather than an if-chain means
the full surface is one readable list, and a test can assert that every op the
frontend calls is in it.

The background work is not here: `Sync` and `Scan` are Stash plugin tasks
(`ops/tasks.py`) and `sync.daemon` only starts or stops the heartbeat.
"""

import datetime

from ..services import scrapers as scrapers_service
from ..services import subscriptions as subscriptions_service
from ..store import (
    catalog,
    db,
    decisions,
    fields,
    images,
    schema,
    shot_cache,
    shots,
    sync_state,
    sync_summary,
    trailers,
    trend,
)
from . import (
    box_profile,
    box_scene,
    entities,
    maintenance,
    owned,
    sync_daemon,
)
from . import (
    downloads as download_ops,
)
from . import scrapers as scraper_ops
from . import source_search as source_search_ops
from . import stats as stats_ops
from . import streams as stream_ops

# These talk to Stash (config, library, job queue) or to a source, so the
# dispatcher hands them the instance this process was started by.
WITH_STASH = (
    "catalog.scenes",
    "catalog.stream",
    "catalog.search",
    "catalog.refresh_owned",
    "catalog.upsert",
    "box.refresh_scene",
    "entities.refresh",
    "entities.list",
    "box.profile",
    "box.studio",
    "box.tag",
    "shots.fetch",
    "trailer.ensure",
    "scrapers.list",
    "scrapers.check",
    "subscriptions.counts",
    "sync.daemon",
    "sync.status",
)

# The ops that read the rule chain; their process sets the order and the
# disabled list once, before the handler reads a rule.
SCRAPER_OPS = (
    "catalog.upsert",
    "box.refresh_scene",
    "shots.fetch",
    "trailer.ensure",
    "scrapers.list",
    "scrapers.check",
)

DEFAULT_REFRESH_HOURS = 24


def _subscribed_ids(payload, stash):
    """The followed performers, studios and tags on the payload's endpoint.

    The subscription is Stash's custom field, so it is read here rather than
    kept in our store: there is one source of truth and no mirror to keep
    fresh. The caller (the page) never supplies the ids.
    """
    endpoint = str(payload.get("endpoint") or "").strip().lower()
    performers = []
    studios = []
    tags = []
    if stash is None:
        return performers, studios, tags
    for row in subscriptions_service.subscribed(stash):
        if endpoint and str(row.get("endpoint") or "").lower() != endpoint:
            continue
        kind = str(row.get("entity_type") or "").lower()
        if kind == "studio":
            studios.append(row.get("stash_id"))
        elif kind == "tag":
            tags.append(row.get("stash_id"))
        else:
            performers.append(row.get("stash_id"))
    return performers, studios, tags


def catalog_scenes(conn, payload, plugin_dir=None, stash=None):
    """`catalog.scenes`, reconciled first when the read is "missing" only.

    "Missing" is answered from the ownership mirror; a read that asks for it
    ensures the mirror describes the library as it is now. Other reads are a
    plain local query and never touch Stash.

    `subscribed_only` narrows the read to the entities the reader follows; the
    ids come from Stash, not from the page.
    """
    if payload.get("missing_only") is True:
        owned.refresh(conn, payload, plugin_dir, stash=stash)
        entities.refresh(conn, payload, plugin_dir, stash=stash)
    if payload.get("subscribed_only") is True:
        performers, studios, tags = _subscribed_ids(payload, stash)
        payload = dict(
            payload,
            performer_ids=performers,
            studio_ids=studios,
            tag_ids=tags,
        )
    return catalog.scenes(conn, payload, plugin_dir)


def subscription_counts(conn, payload, _plugin_dir=None, stash=None):
    """Subscribed performers, studios and tags per source.

    Counted from the rows the sync itself walks (`services.subscriptions`):
    one row per (entity, source) link, grouped here so the settings page does
    not have to page Stash's whole library itself.
    """
    if stash is None:
        return {"counts": []}
    counts = {}
    for row in subscriptions_service.subscribed(stash):
        endpoint = str(row.get("endpoint") or "").strip().lower()
        if not endpoint:
            continue
        bucket = counts.setdefault(
            endpoint,
            {"endpoint": endpoint, "performers": 0, "studios": 0, "tags": 0},
        )
        kind = str(row.get("entity_type") or "").strip().lower()
        if kind == "studio":
            bucket["studios"] += 1
        elif kind == "tag":
            bucket["tags"] += 1
        else:
            bucket["performers"] += 1
    return {"counts": [counts[endpoint] for endpoint in sorted(counts)]}


def sync_status(conn, payload, _plugin_dir=None, stash=None):
    """The page-open due check: is the subscription feed due?

    `syncEnabled` governs the heartbeat only. Opening a Stash page still asks
    this and dispatches `Sync` itself, so a default install keeps the feed
    fresh while someone is using Stash (doc/architecture.md §7.3).
    """
    interval = payload.get("interval_ms")
    if not isinstance(interval, int) or interval <= 0:
        hours = payload.get("refresh_hours")
        if not isinstance(hours, int) or hours <= 0:
            hours = DEFAULT_REFRESH_HOURS
        interval = hours * 60 * 60 * 1000
    keys = [
        row[0]
        for row in conn.execute(
            "SELECT key FROM sync_state WHERE key LIKE 'recent:%' ORDER BY key"
        )
    ]
    now = db.now_ms()
    oldest = None
    due = False
    # "Last sync" is the last pass, not the oldest group's clock — one stale
    # group (or an unsubscribed one, before the prune) would otherwise say the
    # sync had stopped. An empty pass stamps it too, which is what settles this
    # check on an install with nothing subscribed. Older stores have no `last`
    # row, so the oldest group is still the fallback.
    last = sync_state.get(conn, "last")
    if not keys:
        # No subscription clocks: the last pass is the only clock. A fresh
        # install is due once; after that the interval governs, so an install
        # with nothing subscribed stops dispatching an empty Sync per page.
        due = last <= 0 or now - last >= interval
    for key in keys:
        at = sync_state.get(conn, key)
        oldest = at if oldest is None else min(oldest, at)
        if at <= 0 or now - at >= interval:
            due = True
    at = last or oldest or 0
    return {
        "due": due,
        "at": at,
        "age_ms": None if not at else now - at,
        "keys": keys,
        "summary": sync_summary.read(conn),
    }


def trend_performers(conn, payload, plugin_dir=None):
    """The performers in the stored ranking, by how much of it they carry."""
    endpoint = fields.part(payload, "endpoint")
    limit = payload.get("limit", 24)
    if not isinstance(limit, int) or limit <= 0:
        limit = 24
    limit = min(limit, 200)
    genders = payload.get("genders")
    genders = genders if isinstance(genders, list) else []
    # The same scene conditions the ranking read applies, so the performers
    # are drawn from exactly the trending scenes the films list would show.
    include_upcoming = payload.get("include_upcoming") is True
    released_before = (
        None if include_upcoming else datetime.date.today().isoformat()
    )
    return {
        "endpoint": endpoint,
        "performers": catalog.verify_performer_images(
            conn,
            plugin_dir,
            trend.performers(
                conn,
                endpoint,
                limit,
                genders,
                q=payload.get("q"),
                missing_only=payload.get("missing_only") is True,
                decision=stream_ops.decision_mode(payload),
                released_before=released_before,
            ),
        ),
        "fetched_at": trend.fetched_at(conn, endpoint),
    }


def cached_performers(conn, payload, plugin_dir=None):
    """The performers the stored scenes carry, by cached scene count."""
    return {
        "endpoint": fields.part(payload, "endpoint"),
        "performers": catalog.cached_performers(conn, payload, plugin_dir),
    }


def debug_reset(conn, payload, plugin_dir=None):
    """Drop every business table and recreate the schema.

    There is no UI for this: the catalog is a cache, and "clear it" is a
    debugging action, not a product one. `images: true` also removes the
    cached files, not just the ledger.
    """
    payload = payload if isinstance(payload, dict) else {}
    drop_images = payload.get("images") is True
    schema.reset(conn)
    removed = 0
    if drop_images and plugin_dir:
        import os

        from ..services import images as image_service

        root = os.path.join(image_service.asset_root(plugin_dir), "cache")
        try:
            for entry in os.listdir(root):
                try:
                    os.remove(os.path.join(root, entry))
                    removed += 1
                except OSError:
                    pass
        except OSError:
            pass
    return {"ok": True, "version": schema.SCHEMA_VERSION, "images": removed}


OPS = {
    "catalog.upsert": catalog.upsert,
    "catalog.scenes": catalog_scenes,
    "catalog.stream": stream_ops.stream,
    "catalog.search": source_search_ops.run,
    "catalog.refresh_owned": owned.refresh,
    "catalog.scene": catalog.scene,
    "catalog.performer": catalog.performer,
    "catalog.cached_performers": cached_performers,
    "catalog.trend_performers": trend_performers,
    "catalog.remove": catalog.remove,
    "catalog.replace_owned": catalog.replace_owned,
    "decisions.set": decisions.set_op,
    "decisions.clear": decisions.clear_op,
    "decisions.list": decisions.list_op,
    "shots.fetch": shots.fetch,
    "shots.cache": shot_cache.ensure,
    "downloads.list": download_ops.list_rows,
    "downloads.clear": download_ops.clear_row,
    "downloads.import_now": download_ops.import_now,
    "downloads.reset_import": download_ops.reset_import,
    "scrapers.list": scraper_ops.list_rules,
    "scrapers.check": scraper_ops.check_rules,
    "trailer.ensure": trailers.ensure,
    "entities.refresh": entities.refresh,
    "entities.list": entities.list_states,
    "image.ensure": images.ensure,
    "image.reconcile": images.reconcile,
    "box.refresh_scene": box_scene.refresh_scene,
    "box.profile": box_profile.profile,
    "box.studio": box_profile.studio,
    "box.tag": box_profile.tag,
    "subscriptions.counts": subscription_counts,
    "sync.daemon": sync_daemon.action,
    "sync.status": sync_status,
    "stats.box": stats_ops.box_stats,
    "stats.images": stats_ops.image_stats,
    "stats.media": stats_ops.media_stats,
    # The settings page's database section: what the file holds, and the
    # operations on it (see ops/maintenance.py).
    "db.stats": maintenance.stats,
    "db.maintenance": maintenance.maintenance,
    "db.clear": maintenance.clear,
    "debug.reset": debug_reset,
}


def run(op, payload, plugin_dir, stash=None):
    """Entry point used by the mode dispatcher."""
    op = (op or "load").strip().lower()
    payload = payload if isinstance(payload, dict) else {}

    conn = db.connect(db.db_path(plugin_dir))
    try:
        schema.ensure_schema(conn)
        handler = OPS.get(op)
        if handler is None:
            raise ValueError("unknown store op: {}".format(op))
        if op in SCRAPER_OPS:
            scrapers_service.set_config(
                stash.config() if stash is not None else {}
            )
        if op in WITH_STASH:
            return handler(conn, payload, plugin_dir, stash=stash)
        if op == "debug.reset":
            return handler(conn, payload, plugin_dir)
        return handler(conn, payload, plugin_dir)
    finally:
        conn.close()
