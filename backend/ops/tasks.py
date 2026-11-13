"""The two Stash plugin tasks: `Sync` and `Scan`.

They are Stash jobs, not a queue of our own: one process per task, one job in
Stash's JobManager (serial by default), progress on stderr with Stash's own
markers, cancel by killing the process. The store keeps only the timestamps
that decide when a sync is due (`sync_state`) and how much of a stream is
stored (`stream_state`).

`Sync` refreshes the subscription window and nothing else. `Scan` walks one
entity's whole filmography, or every subscribed entity, without a page budget.
"""

import math
import sys
import time

from .. import log
from .. import settings as settings_service
from ..services import box as box_service
from ..services import queries, scrapers, sources
from ..services import subscriptions as subscriptions_service
from ..store import catalog, db, images, streams, sync_state, sync_summary
from . import entities, import_task, owned

PAGE = queries.PER_PAGE
DEFAULT_RECENT_DAYS = 30
DEFAULT_REFRESH_HOURS = 24
# The clock the settings page reads as "last sync"; `recent:*` stays per group.
LAST_PASS_KEY = "last"
# One request per page, so the request limit is the page budget.
DEFAULT_REQUESTS_PER_PASS = 10
SCAN_PAUSE = 0.5


def _progress(fraction):
    """Stash's task progress marker: one float per line, on stderr."""
    try:
        sys.stderr.write("\x01p\x02{}\n".format(round(max(0.0, min(1.0, fraction)), 3)))
        sys.stderr.flush()
    except Exception:
        pass


def _message(text):
    try:
        sys.stderr.write("\x01i\x02{}\n".format(text))
        sys.stderr.flush()
    except Exception:
        pass


def _int_setting(config, key, default):
    try:
        value = int(str((config or {}).get(key) or "").strip())
    except (TypeError, ValueError):
        return default
    return value if value > 0 else default


def _groups(subscriptions):
    out = {}
    for row in subscriptions:
        kind = str(row.get("entity_type") or "").strip().lower()
        endpoint = str(row.get("endpoint") or "").strip().lower()
        stash_id = str(row.get("stash_id") or "").strip().lower()
        if kind not in ("performer", "studio", "tag") or not endpoint or not stash_id:
            continue
        out.setdefault((endpoint, kind), []).append(stash_id)
    return out


def _walk_recent(conn, box, endpoint, kind, ids, cutoff, page_budget,
                 plugin_dir=""):
    """One subscription group's window, newest first.

    Stops at the budget, at a short page, or at the first page that reaches
    past the window — the rest of the filmography is what the tab or `Scan`
    is for.

    `truncated` is true only for the budget case: the window still had more
    when the pages ran out, so the group is not fully refreshed and the
    settings page warns about it.
    """
    pages = 0
    upserted = 0
    truncated = True
    for page in range(1, page_budget + 1):
        if page > 1:
            time.sleep(0.25)
        result = box_service.scene_page(
            box,
            queries.scene_input(
                "entity:" + kind,
                ids[0],
                page,
                PAGE,
                cutoff=cutoff,
                ids=ids,
            ),
        )
        scenes = result.get("scenes") or []
        rows = queries.catalog_rows(result)
        written = catalog.upsert(conn, {
            "endpoint": endpoint,
            "scenes": rows,
        }, plugin_dir)
        upserted += written.get("upserted", 0)
        pages += 1
        _progress(min(page / float(page_budget), 0.99))
        if len(scenes) < PAGE:
            truncated = False
            break
        if any((scene.get("release_date") or "") < cutoff for scene in scenes):
            truncated = False
            break
    return pages, upserted, truncated


def _flag(ctx, key):
    """A task argument as a boolean, however the caller sent it."""
    return str(ctx.arg(key) or "").strip().lower() in ("true", "1", "yes", "on")


def sync(conn, ctx):
    """Refresh each due subscription group's recent window.

    `force` runs every group regardless of its clock: the reader asked now.
    It still respects the recent range and the request limit — this is a
    normal pass brought forward, not a full crawl (`Scan` is that).
    """
    # The read path drops ledger rows whose file is gone; this is the other
    # direction — files nothing references. It runs before the early return
    # below so an install with no subscriptions still sweeps.
    try:
        images.reconcile(conn, {}, ctx.plugin_dir)
    except Exception as exc:  # noqa: BLE001 - maintenance, never fails a pass
        log.warn("Sync: image sweep failed: {}".format(exc))
    config = ctx.stash.config() if ctx.stash is not None else {}
    scrapers.set_config(config)
    subscriptions = subscriptions_service.subscribed(ctx.stash)
    groups = _groups(subscriptions)
    if not subscriptions:
        log.info("Sync: nothing subscribed")
        _message("No subscribed performers, studios or tags")
        # The clocks of the last subscription outlive it. Kept, they make the
        # feed look due forever, so every heartbeat tick and every page load
        # dispatches an empty pass that returns here again. Prune them, and
        # stamp the pass so the interval starts from this check.
        sync_state.prune(conn, [])
        sync_state.mark(conn, LAST_PASS_KEY, db.now_ms())
        return {"pages": 0, "upserted": 0, "groups": 0}

    boxes = sources.boxes_from({}, ctx.stash)
    # A subscription link outlives the box it pointed at: removing or editing
    # a stash-box leaves its stash_ids behind. A group whose endpoint is no
    # longer configured can never be refreshed, so it is dropped like an
    # unsubscribed one — otherwise its clock stays stale and every heartbeat
    # tick and page load dispatches a pass that does nothing.
    reachable = {
        (endpoint, kind): ids
        for (endpoint, kind), ids in groups.items()
        if endpoint in boxes
    }
    if not reachable:
        log.info("Sync: no configured source for the subscribed links")
        _message("No configured source matches the subscribed links")
        sync_state.prune(conn, [])
        sync_state.mark(conn, LAST_PASS_KEY, db.now_ms())
        return {"pages": 0, "upserted": 0, "groups": 0}

    cutoff = settings_service.cutoff_date(
        _int_setting(config, "recentDays", DEFAULT_RECENT_DAYS)
    )
    interval = _int_setting(
        config, "recentRefreshHours", DEFAULT_REFRESH_HOURS
    ) * 60 * 60 * 1000
    page_budget = _int_setting(
        config, "syncRequestLimit", DEFAULT_REQUESTS_PER_PASS
    )

    # The library mirror is what "missing" is answered from; refresh it before
    # the rows so the read that follows is already honest. It reads Stash's own
    # SQLite file (see ops/owned.py) and is a no-op if the file is unreachable.
    known = owned.refresh(
        conn,
        {
            "boxes": [
                {"endpoint": endpoint, "api_key": box.get("api_key", "")}
                for endpoint, box in boxes.items()
            ]
        },
        ctx.plugin_dir,
        stash=ctx.stash,
    )
    # The states a list read filters on; refreshed alongside ownership so a
    # state edited in Stash's own UI lands without waiting for a page.
    entities.refresh(conn, {}, ctx.plugin_dir, stash=ctx.stash)

    # A group that is gone leaves its clock behind; keeping it would hold the
    # "last sync" reading at the day it stopped and make every pass look due.
    sync_state.prune(
        conn,
        [
            "recent:{}:{}".format(endpoint, kind)
            for (endpoint, kind) in reachable
        ],
    )
    now = db.now_ms()
    pages = 0
    upserted = 0
    ran = 0
    truncated = 0
    force = _flag(ctx, "force")
    for (endpoint, kind), ids in sorted(reachable.items()):
        box = boxes.get(endpoint)
        if box is None:
            continue
        key = "recent:{}:{}".format(endpoint, kind)
        if not force:
            due, _at = sync_state.due(conn, key, interval, now)
            if not due:
                continue
        _message("Refreshing {} {}".format(kind, endpoint))
        walked, written, cut = _walk_recent(
            conn, box, endpoint, kind, ids, cutoff, page_budget,
            ctx.plugin_dir,
        )
        sync_state.mark(conn, key)
        pages += walked
        upserted += written
        ran += 1
        if cut:
            truncated += 1

    # The page reports this as "last sync": the pass that actually refreshed
    # something, not the oldest group underneath it.
    if ran:
        sync_state.mark(conn, LAST_PASS_KEY, now)
        # The same numbers this pass logs, kept for the settings page.
        sync_summary.record(conn, ran, pages, upserted, truncated, now)
        if truncated:
            log.info(
                "Sync: {} group(s) hit the request limit of {}".format(
                    truncated, page_budget
                )
            )
            _message(
                "{} group(s) hit the request limit; raise it or narrow the "
                "recent range".format(truncated)
            )
    _progress(1.0)
    log.info(
        "Sync: {} groups, {} pages, {} rows".format(ran, pages, upserted)
    )
    return {
        "pages": pages,
        "upserted": upserted,
        "groups": ran,
        "truncated": truncated,
        "owned": known["count"],
    }


def _scope_targets(scope, subscriptions):
    """`entity:<endpoint>|<kind>|<box id>` or `subscribed`."""
    scope = str(scope or "").strip()
    if scope == "subscribed":
        out = []
        for row in subscriptions:
            out.append((
                str(row.get("endpoint") or "").strip().lower(),
                str(row.get("entity_type") or "").strip().lower(),
                str(row.get("stash_id") or "").strip().lower(),
            ))
        return out
    if scope.startswith("entity:"):
        parts = scope[len("entity:"):].split("|")
        if len(parts) == 3 and all(parts):
            endpoint, kind, target_id = parts
            if kind in ("performer", "studio", "tag"):
                return [(endpoint.strip().lower(), kind, target_id.strip().lower())]
    return []


def _scan_scope(ctx):
    """The scan scope, however the caller sent it.

    The page's Scan buttons pass `scope` as a top-level argument, beside the
    manifest's `mode`/`task` defaults; a caller that sends a `payload` map is
    what the tests use. Both shapes mean the same thing.
    """
    payload = ctx.raw_arg("payload")
    scope = ""
    if isinstance(payload, dict):
        scope = str(payload.get("scope") or "")
    if not scope:
        scope = str(ctx.arg("scope") or "")
    return scope.strip()


def scan(conn, ctx):
    """Walk one entity, or every subscribed entity, without a page budget."""
    config = ctx.stash.config() if ctx.stash is not None else {}
    scrapers.set_config(config)
    scope = _scan_scope(ctx)
    subscriptions = subscriptions_service.subscribed(ctx.stash)
    targets = _scope_targets(scope, subscriptions)
    if not targets:
        # Clicking Scan in Stash's Tasks page must not crawl the world: the
        # scope is the request, and there is none.
        log.info("Scan: no scope, nothing to do")
        _message("Scan needs a scope (open it from a performer or studio tab)")
        return {"pages": 0, "targets": 0}

    boxes = sources.boxes_from({}, ctx.stash)

    total_pages = 0
    done_pages = 0
    for endpoint, kind, target_id in targets:
        box = boxes.get(endpoint)
        if box is None:
            continue
        count = box_service.scene_count(
            box, queries.scene_input("entity:" + kind, target_id, 1, 1)
        )
        pages_total = max(1, int(math.ceil(count / float(PAGE))))
        total_pages += pages_total
        key = "entity:{}:{}".format(kind, target_id)
        # The whole filmography, from the head: an addition the source dated
        # back (a 2019 scene entered today) lands in the middle, and a walk
        # that resumed after the stored pages would step over it. The writes
        # are upserts, so the pages already stored cost requests, not damage.
        start = 1
        _message("Scanning {} {}: {} pages".format(kind, target_id, pages_total))
        for page in range(start, pages_total + 1):
            streams.lock(conn, endpoint, key)
            result = box_service.scene_page(
                box, queries.scene_input("entity:" + kind, target_id, page, PAGE)
            )
            rows = queries.catalog_rows(result)
            catalog.upsert(conn, {
                "endpoint": endpoint,
                "scenes": rows,
            }, ctx.plugin_dir)
            streams.save(conn, endpoint, key, pages=page, total=count)
            done_pages += 1
            _progress(min(done_pages / float(total_pages), 0.99))
            if len(result.get("scenes") or []) < PAGE:
                streams.save(conn, endpoint, key, pages=pages_total, total=count)
                break
            time.sleep(SCAN_PAUSE)
        # A full walk reads the head too, so the 12-hour clock is confirmed by
        # it: the byline's "refreshed … ago" is true again.
        streams.save(conn, endpoint, key, fetched_at=db.now_ms())

    _progress(1.0)
    log.info(
        "Scan: {} targets, {} pages".format(len(targets), done_pages)
    )
    return {"pages": done_pages, "targets": len(targets)}


def trailer(conn, ctx):
    """Fetch one scene's preview into the cache, reporting progress.

    The carousel starts this job after `trailer.ensure` answers `ready`, so a
    100 MB preview runs where Stash can show it in the task queue and cancel
    it, instead of blocking an operation for minutes.
    """
    from ..store import trailers

    scrapers.set_config(ctx.stash.config() if ctx.stash is not None else {})

    def report(size, total):
        if total > 0:
            _progress(size / float(total))

    result = trailers.download(
        conn,
        {
            "endpoint": str(ctx.arg("endpoint") or ""),
            "scene_id": str(ctx.arg("scene_id") or "").strip(),
            "url": str(ctx.arg("url") or "").strip(),
            "cache_mb": ctx.arg("cache_mb"),
        },
        ctx.plugin_dir,
        on_progress=report,
    )
    if result.get("status") == "ok":
        _progress(1.0)
    elif result.get("status") == "error":
        _message("trailer: " + str(result.get("error") or "failed"))
    log.info("Trailer: {}".format(result.get("status")))
    return result


def run(ctx):
    task = str(ctx.arg("task") or "").strip().lower()
    handler = {
        "sync": sync,
        "scan": scan,
        "trailer": trailer,
        "import": import_task.run,
    }.get(task)
    if handler is None:
        raise ValueError("unknown task: {}".format(task or "(empty)"))
    from ..store import schema

    conn = db.connect(db.db_path(ctx.plugin_dir))
    try:
        schema.ensure_schema(conn)
        return handler(conn, ctx)
    finally:
        conn.close()
