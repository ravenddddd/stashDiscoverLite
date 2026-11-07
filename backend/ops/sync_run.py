"""The crawl: one job at a time, on the server.

The browser used to drive this: it fetched a box page, mapped it, and asked
the store to keep it. Now the page asks for a job and the server does the
fetching — the sources come from Stash's own configuration, the library from
its GraphQL, the queue and the rows from the store.

A job is one of three things:

- `entity`: one performer or studio, subscribed or not (a manual request);
- `entities`: every subscribed entity (a manual "sync everything");
- `streams`: the subscription-filtered `recent` groups and `trending`.

Every walk starts at page 1. "The newest N" is what an entity means, and a
scene inserted in the middle must not be skipped, so nothing is resumed — a
walk that runs out of budget simply stops and the next one starts over.
"""

import datetime
import json

from .. import settings as settings_service
from ..services import box as box_service
from ..services import subscriptions as subscriptions_service
from ..store import catalog, db, jobs, ranks
from ..store import images as images_store
from ..store import sync as queue

DEFAULT_PER_PAGE = 100
DEFAULT_MAX_PAGES = 20
MAX_MAX_PAGES = 200
DEFAULT_ENTITY_LIMIT = 100
DEFAULT_FRESHNESS_MINUTES = 1440


def _int(payload, key, default, lo, hi):
    value = payload.get(key)
    if not isinstance(value, (int, float)):
        return default
    return max(lo, min(hi, int(value)))


def _truthy(value):
    if isinstance(value, bool):
        return value
    return str(value or "").strip().lower() in ("true", "1", "yes", "on")


def _boxes(payload, stash):
    """The configured sources, keyed by endpoint (lower-cased).

    Payload first (a test or a caller can set them), otherwise Stash's own
    configuration — the process is authenticated against Stash, so the page
    never has to hand a key over.
    """
    out = {}
    boxes = payload.get("boxes")
    if boxes is None and stash is not None:
        boxes = stash.stash_boxes()
    if not isinstance(boxes, list):
        raise ValueError("sync.run needs the configured sources")
    for entry in boxes:
        if not isinstance(entry, dict):
            continue
        endpoint = str(entry.get("endpoint") or "").strip().lower()
        if not endpoint:
            continue
        out[endpoint] = {
            "endpoint": endpoint,
            "api_key": str(entry.get("api_key") or "").strip(),
        }
    return out


def scene_input(kind, target_id, page, per_page, recent_cutoff, ids=None):
    """The `SceneQueryInput` for one target kind.

    Flat, not Stash's `scene_filter`/`filter`: stash-box takes sort, direction,
    paging and the criteria as siblings. Wrapping them answers 422.

    A `recent` target is one group — the subscribed performers or the
    subscribed studios — not the whole source, and `INCLUDES` with a list is
    an OR: "any of these".
    """
    query = {
        "sort": "TRENDING" if kind == "trending" else "DATE",
        "direction": "DESC",
        "page": page,
        "per_page": per_page,
    }
    if kind == "recent":
        if recent_cutoff:
            query["date"] = {
                "value": recent_cutoff,
                "modifier": "GREATER_THAN",
            }
        field = "studios" if target_id == "studio" else "performers"
        if ids:
            query[field] = {"value": list(ids), "modifier": "INCLUDES"}
    elif kind in ("performer", "studio"):
        query["studios" if kind == "studio" else "performers"] = {
            "value": [target_id],
            "modifier": "INCLUDES",
        }
    return query


def catalog_rows(page):
    """The box's page reduced to the row shape `catalog.upsert` stores.

    Same mapping as `toCatalogRows` in the frontend: the catalog carries what
    the modal shows, so a card and a dialog need no second request.
    """
    rows = []
    for scene in page.get("scenes") or []:
        if not isinstance(scene, dict):
            continue
        performers = []
        for entry in scene.get("performers") or []:
            performer = (entry or {}).get("performer") or {}
            if not performer.get("id"):
                continue
            images = performer.get("images") or []
            performers.append({
                "id": str(performer.get("id")),
                "name": performer.get("name") or "",
                "image": (images[0] or {}).get("url") if images else "",
                "gender": performer.get("gender") or "",
                "birth_date": performer.get("birth_date") or "",
                "country": performer.get("country") or "",
                "aliases": performer.get("aliases") or [],
            })
        urls = []
        for entry in scene.get("urls") or []:
            if not (entry or {}).get("url"):
                continue
            site = entry.get("site") or {}
            category = site.get("category") or {}
            urls.append({
                "url": entry["url"],
                "site": site.get("name") or "",
                "icon": site.get("icon") or "",
                "category": category.get("name") or "",
                "category_order": category.get("sort_order") or 0,
            })
        rows.append({
            "id": str(scene.get("id") or ""),
            "code": scene.get("code") or "",
            "title": scene.get("title") or "",
            "release_date": scene.get("release_date") or "",
            "production_date": scene.get("production_date") or "",
            "director": scene.get("director") or "",
            "duration": scene.get("duration") or 0,
            "studio": (
                {
                    "id": str((scene.get("studio") or {}).get("id") or ""),
                    "name": (scene.get("studio") or {}).get("name") or "",
                }
                if scene.get("studio")
                else None
            ),
            "details": scene.get("details") or "",
            "images": [
                (image or {}).get("url")
                for image in (scene.get("images") or [])[:1]
                if (image or {}).get("url")
            ],
            "urls": urls,
            "tags": [
                {
                    "id": str((tag or {}).get("id") or ""),
                    "name": (tag or {}).get("name") or "",
                }
                for tag in scene.get("tags") or []
                if (tag or {}).get("id") or (tag or {}).get("name")
            ],
            "performers": performers,
        })
    return rows


def build_targets(boxes, subscriptions):
    """What the queue should contain.

    - one `recent` target per (source, subscription kind): the subscribed
      performers of that source, or its subscribed studios, inside the window;
    - one `trending` target per source (the only source-wide stream);
    - one full-filmography target per subscribed entity.

    A group with no subscriptions queues nothing: without ids to ask for,
    "recent" would be the whole source, which is a feed nobody asked for.
    """
    endpoints = {endpoint: True for endpoint in boxes}
    out = []
    seen = set()
    groups = {}

    def add(endpoint, kind, target_id):
        endpoint = str(endpoint or "").lower()
        if endpoint not in endpoints:
            return
        target_id = str(target_id or "").strip().lower()
        key = (endpoint, kind, target_id)
        if key in seen:
            return
        seen.add(key)
        out.append({"endpoint": endpoint, "kind": kind, "target_id": target_id})

    for row in subscriptions:
        kind = str(row.get("entity_type") or "").strip().lower()
        if kind not in ("performer", "studio"):
            continue
        endpoint = str(row.get("endpoint") or "").strip().lower()
        stash_id = str(row.get("stash_id") or "").strip().lower()
        if not endpoint or not stash_id:
            continue
        groups.setdefault((endpoint, kind), []).append(stash_id)
        add(endpoint, kind, stash_id)
    for endpoint in endpoints:
        for group in ("performer", "studio"):
            if groups.get((endpoint, group)):
                add(endpoint, "recent", group)
        add(endpoint, "trending", "")
    return out


def _subscriptions(stash):
    """The subscribed entities, as Stash reports them (see services/subscriptions)."""
    return subscriptions_service.subscribed(stash) if stash is not None else []


def _ids_by_group(subscriptions):
    out = {}
    for row in subscriptions:
        out.setdefault((row["endpoint"], row["entity_type"]), []).append(
            row["stash_id"]
        )
    return out


def walk_target(
    conn,
    box,
    endpoint,
    kind,
    target_id,
    ids,
    per_page,
    cutoff,
    scenes_limit,
    page_budget,
    job_id=None,
):
    """Crawl one target until it is finished, capped, or out of budget."""
    page = 1
    pages = 0
    upserted = 0
    errors = []
    status = "done"
    full = False

    while pages < page_budget:
        # The lease says "this job is alive". Without this a long walk outlives
        # its own lease and the next tick fails it as if the worker had died.
        if job_id:
            jobs.renew(conn, job_id)
        try:
            result = box_service.scene_page(
                box,
                scene_input(kind, target_id, page, per_page, cutoff, ids),
            )
        except box_service.BoxError as error:
            errors.append(error.message)
            status = "error"
            break

        scenes = result.get("scenes") or []
        rows = catalog_rows(result)
        # The entity walks are the subscription; the two streams are named as
        # they are, and only `trending` reaches outside it.
        origin = kind if kind in ("recent", "trending") else "entity"
        upsert = catalog.upsert(
            conn, {"endpoint": endpoint, "scenes": rows, "origin": origin}
        )
        upserted += upsert.get("upserted", 0)
        errors.extend(upsert.get("errors") or [])
        pages += 1

        # The order is the information: a ranking is captured as it arrived.
        if kind == "trending":
            ranks.capture(conn, {
                "endpoint": endpoint,
                "list": "trending",
                "scenes": [
                    {"id": row["id"], "rank": index + 1}
                    for index, row in enumerate(rows)
                ],
            })
            full = True
            break

        window_done = bool(
            kind == "recent"
            and cutoff
            and any((scene.get("release_date") or "") < cutoff for scene in scenes)
        )
        all_known = bool(scenes) and upsert.get("known", 0) >= len(scenes)
        short_page = len(scenes) < per_page

        if short_page or all_known or window_done:
            full = True
            break
        if (
            kind in ("performer", "studio")
            and scenes_limit
            and pages * per_page >= scenes_limit
        ):
            status = "capped"
            break
        page += 1
    else:
        status = "partial"

    return {
        "pages": pages,
        "upserted": upserted,
        "errors": errors,
        "status": status,
        "full": full,
    }


def _report(conn, endpoint, kind, target_id, walked):
    """Record what a walk did on the target row (the freshness clock)."""
    queue.report(conn, {
        "endpoint": endpoint,
        "kind": kind,
        "target_id": target_id,
        "cursor_page": 1,
        "status": "error" if walked["status"] == "error" else "done",
        "error": (walked["errors"] or [""])[0]
        if walked["status"] == "error"
        else "",
        "pages": walked["pages"],
        "upserts": walked["upserted"],
        "last_full_at": 1 if walked["full"] else None,
    })


def walk_entity(
    conn, boxes, endpoint, kind, stash_id, ids, per_page, cutoff, limit, budget,
    job_id=None,
):
    box = boxes.get(str(endpoint).lower())
    if box is None:
        walked = {
            "pages": 0,
            "upserted": 0,
            "errors": ["source is not configured"],
            "status": "error",
            "full": False,
        }
    else:
        walked = walk_target(
            conn, box, endpoint, kind, stash_id, ids, per_page, cutoff,
            limit, budget, job_id,
        )
    _report(conn, endpoint, kind, stash_id, walked)
    return walked


def _ensure_target(conn, endpoint, kind, target_id):
    conn.execute(
        "INSERT OR IGNORE INTO sync_targets"
        "(endpoint, kind, target_id, cursor_page, status)"
        " VALUES(?, ?, ?, 1, 'idle')",
        (endpoint, kind, target_id),
    )
    conn.commit()


def execute_job(conn, job, boxes, per_page, cutoff, page_budget, subscriptions):
    """Run one job and return what it did."""
    kind = job["kind"]
    limit = job.get("scenes_limit") or 0
    summary = {"pages": 0, "upserted": 0, "errors": [], "entities": 0}
    ids_by_group = _ids_by_group(subscriptions)

    if kind in ("entity", "entities"):
        if kind == "entity":
            parts = str(job.get("scope") or "").split("|")
            wanted = [tuple((parts + ["", "", ""])[:3])]
        else:
            wanted = [
                (row["endpoint"], row["entity_type"], row["stash_id"])
                for row in subscriptions
            ]
        for endpoint, entity_type, stash_id in wanted:
            if (
                not endpoint
                or entity_type not in ("performer", "studio")
                or not stash_id
            ):
                continue
            _ensure_target(conn, endpoint, entity_type, stash_id)
            walked = walk_entity(
                conn, boxes, endpoint, entity_type, stash_id, None,
                per_page, cutoff, limit, page_budget, job.get("id"),
            )
            summary["pages"] += walked["pages"]
            summary["upserted"] += walked["upserted"]
            summary["errors"].extend(walked["errors"])
            summary["entities"] += 1
            if summary["pages"] >= page_budget:
                break
        return summary

    if kind == "recent":
        # Every source's recent groups, in one job: the page shows them
        # merged, so they are refreshed together.
        targets = conn.execute(
            "SELECT endpoint, target_id FROM sync_targets"
            " WHERE kind = 'recent' ORDER BY endpoint, target_id"
        ).fetchall()
        for endpoint, group in targets:
            ids = ids_by_group.get((endpoint, group))
            if not ids:
                continue
            walked = walk_entity(
                conn, boxes, endpoint, "recent", group, ids,
                per_page, cutoff, 0, page_budget, job.get("id"),
            )
            summary["pages"] += walked["pages"]
            summary["upserted"] += walked["upserted"]
            summary["errors"].extend(walked["errors"])
            if summary["pages"] >= page_budget:
                break
        jobs.mark_scheduled(conn, "recent")
        return summary

    if kind == "trending":
        # One source: the page shows one ranking at a time.
        endpoint = str(job.get("scope") or "").strip().lower()
        if endpoint and endpoint not in boxes:
            return summary
        targets = conn.execute(
            "SELECT endpoint FROM sync_targets WHERE kind = 'trending'"
            + (" AND endpoint = ?" if endpoint else "")
            + " ORDER BY endpoint",
            (endpoint,) if endpoint else (),
        ).fetchall()
        for (target_endpoint,) in targets:
            walked = walk_entity(
                conn, boxes, target_endpoint, "trending", "",
                None, per_page, cutoff, 0, page_budget, job.get("id"),
            )
            summary["pages"] += walked["pages"]
            summary["upserted"] += walked["upserted"]
            summary["errors"].extend(walked["errors"])
            if summary["pages"] >= page_budget:
                break
        return summary

    return summary


def _local_now():
    return datetime.datetime.now()


def _minutes(value, default):
    try:
        number = int(str(value).strip())
    except (TypeError, ValueError):
        return default
    return max(0, number) if number >= 0 else default


def _due_entity(conn, freshness_minutes, now):
    """The least recently walked subscribed entity, if it is due."""
    cutoff = now - freshness_minutes * 60_000
    return conn.execute(
        "SELECT endpoint, kind, target_id FROM sync_targets"
        " WHERE kind IN ('performer', 'studio')"
        "   AND (last_synced_at IS NULL OR last_synced_at < ?)"
        " ORDER BY COALESCE(last_synced_at, 0), endpoint, target_id LIMIT 1",
        (cutoff,),
    ).fetchone()


def _streams_due(conn, configured_at, now):
    """True when today's stream run is due.

    `streamsAt` is a local HH:MM. An empty value adopts the current time the
    first time it is seen and stores it, so "daily" means "at the time the
    user first enabled it" without needing a settings write.
    """
    moment = _local_now()
    at = str(configured_at or "").strip()
    if not at:
        row = conn.execute(
            "SELECT last_run_at FROM sync_schedule WHERE key = 'streams_at'"
        ).fetchone()
        if row and row[0]:
            at = _HHMM(int(row[0]))
        else:
            at = moment.strftime("%H:%M")
            conn.execute(
                "INSERT INTO sync_schedule(key, last_run_at) VALUES('streams_at', ?)"
                " ON CONFLICT(key) DO UPDATE SET last_run_at=excluded.last_run_at",
                (_hundredths(at),),
            )
            conn.commit()
    try:
        hour, minute = (int(part) for part in at.split(":", 1))
    except (ValueError, TypeError):
        hour, minute = 12, 0
    scheduled = moment.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if moment < scheduled:
        return False
    row = conn.execute(
        "SELECT last_run_at FROM sync_schedule WHERE key = 'streams'"
    ).fetchone()
    last = row[0] if row else 0
    return last < int(scheduled.timestamp() * 1000)


def _hundredths(text):
    """HH:MM as a number, so the adopted time survives a restart."""
    try:
        hour, minute = (int(part) for part in str(text).split(":", 1))
    except (ValueError, TypeError):
        return 0
    return hour * 100 + minute


def _HHMM(value):
    return "{:02d}:{:02d}".format(int(value) // 100, int(value) % 100)


def _fetch_images(conn, plugin_dir, limit=24):
    """Drain a few missing covers; a pass should end in seconds."""
    try:
        fetched = images_store.ensure(
            conn, {"missing": True, "limit": limit}, plugin_dir
        )
        return len((fetched or {}).get("files") or {})
    except Exception:  # images are a bonus, never the job
        return 0


def tick(conn, payload, plugin_dir=None, stash=None):
    """The worker: heartbeat, enqueue what is due, run at most one job."""
    jobs.heartbeat(conn, source=str(payload.get("source") or "tick"))
    cfg = stash.config() if stash is not None else {}
    boxes = _boxes(payload, stash)
    per_page = _int(payload, "per_page", DEFAULT_PER_PAGE, 1, 500)
    recent_days = _int(payload, "recent_days", 0, 0, 3650)
    page_budget = _int(
        payload,
        "max_pages",
        _int({"v": cfg.get("syncPagesPerPass")}, "v", DEFAULT_MAX_PAGES, 1, MAX_MAX_PAGES),
        1,
        MAX_MAX_PAGES,
    )
    cutoff = settings_service.cutoff_date(recent_days)
    now = db.now_ms()

    enqueued = []
    if boxes:
        queue.targets(
            conn, {"targets": build_targets(boxes, _subscriptions(stash))}
        )
        if _truthy(cfg.get("syncEnabled")):
            freshness = _minutes(
                cfg.get("freshnessMinutes"), DEFAULT_FRESHNESS_MINUTES
            )
            due = _due_entity(conn, freshness, now)
            if due:
                enqueued.append(jobs.enqueue(conn, {
                    "kind": "entity",
                    "scope": "{}|{}|{}".format(due[0], due[1], due[2]),
                    "scenes_limit": _minutes(
                        cfg.get("entityLimit"), DEFAULT_ENTITY_LIMIT
                    ),
                }))

    job, why = jobs.claim_next(conn, now)
    if job is None:
        return {"status": why, "enqueued": enqueued, "job": None}

    try:
        summary = execute_job(
            conn, job, boxes, per_page, cutoff, page_budget, _subscriptions(stash)
        )
        jobs.finish(conn, job["id"], "done", result=json.dumps(summary))
        return {
            "status": "done",
            "enqueued": enqueued,
            "job": job,
            "summary": summary,
        }
    except Exception as error:  # a bad job must not take the worker down
        jobs.finish(conn, job["id"], "error", error=str(error))
        return {
            "status": "error",
            "enqueued": enqueued,
            "job": job,
            "error": str(error),
        }


def _preferred_endpoint(boxes, cfg):
    """The source the page shows when it has no explicit selection."""
    preferred = str(cfg.get("preferredBox") or "").strip().lower()
    if preferred:
        for endpoint in boxes:
            if preferred in endpoint:
                return endpoint
    return next(iter(boxes)) if boxes else ""


def refresh(conn, payload, plugin_dir=None, stash=None):
    """Refresh what a page is about to show, if its cooldown has passed.

    This is the one path that runs because someone is looking: a ranking is one
    request and the feed is a few, so waiting for a daily schedule would show
    yesterday's data for no saving. It still goes through the queue, so it can
    never run beside the background job.
    """
    what = str(payload.get("what") or "").strip().lower()
    cfg = stash.config() if stash is not None else {}
    boxes = _boxes(payload, stash)
    if not boxes:
        return {"refreshed": False, "reason": "no-source"}
    # The targets a job walks live in `sync_targets`, and `catalog.clear`
    # deletes them with the rest of the bookkeeping. Without this the job the
    # button runs finds nothing to walk, reports success, and writes no rows —
    # "刷新热门 → 成功 → 0 部影片". Cheap and idempotent, so it runs every time.
    queue.targets(conn, {"targets": build_targets(boxes, _subscriptions(stash))})
    now = db.now_ms()
    recent_days = _int({"v": cfg.get("recentDays")}, "v", 180, 0, 3650)
    cutoff = settings_service.cutoff_date(recent_days)
    page_budget = _int(
        {"v": cfg.get("syncPagesPerPass")}, "v", DEFAULT_MAX_PAGES, 1, MAX_MAX_PAGES
    )

    if what == "trending":
        endpoint = str(payload.get("endpoint") or "").strip().lower()
        endpoint = endpoint or _preferred_endpoint(boxes, cfg)
        if endpoint not in boxes:
            return {"refreshed": False, "reason": "unknown-source"}
        minutes = _minutes(cfg.get("trendingRefreshMinutes"), 30)
        row = conn.execute(
            "SELECT MAX(captured_at) FROM rank_snapshots"
            " WHERE endpoint = ? AND list = 'trending'",
            (endpoint,),
        ).fetchone()
        last = (row[0] if row else 0) or 0
        if payload.get("force") is not True and now - last < minutes * 60_000:
            return {"refreshed": False, "reason": "fresh", "age_ms": now - last}
        job = {"kind": "trending", "scope": endpoint, "scenes_limit": 0}
    elif what == "recent":
        minutes = _minutes(cfg.get("recentRefreshMinutes"), 720)
        due, last = jobs.scheduled(conn, "recent", minutes * 60_000, now)
        if payload.get("force") is not True and not due:
            return {"refreshed": False, "reason": "fresh", "age_ms": now - last}
        job = {"kind": "recent", "scope": "", "scenes_limit": 0}
    else:
        raise ValueError("what must be trending or recent")

    # Asking twice for the same stream must not stack two jobs: the answer is
    # the one already waiting, and leaving it out is what kept the page's own
    # refresh piling duplicates into a queue it then reported as "busy".
    pending = conn.execute(
        "SELECT id FROM sync_jobs WHERE status='queued' AND kind=? AND scope=?"
        " ORDER BY id LIMIT 1",
        (job["kind"], job["scope"]),
    ).fetchone()
    if pending is not None:
        return {"refreshed": False, "reason": "queued", "job": pending[0]}

    queued = jobs.enqueue(conn, {
        "kind": job["kind"],
        "scope": job["scope"],
        "manual": True,
    })
    if jobs.running_count(conn):
        # The queue runs one job at a time; ours waits its turn.
        return {"refreshed": False, "reason": "busy", "job": queued["id"]}
    claimed = jobs.claim_id(conn, queued["id"], now)
    if claimed is None:
        return {"refreshed": False, "reason": "busy", "job": queued["id"]}
    try:
        summary = execute_job(
            conn, claimed, boxes, DEFAULT_PER_PAGE, cutoff, page_budget,
            _subscriptions(stash),
        )
        jobs.finish(conn, claimed["id"], "done", result=json.dumps(summary))
        # A job that walked nothing did not refresh anything, whatever the
        # process did: say so instead of "done".
        if not summary.get("pages"):
            return {
                "refreshed": False,
                "reason": "empty",
                "job": claimed,
                "summary": summary,
            }
        return {"refreshed": True, "job": claimed, "summary": summary}
    except Exception as error:
        jobs.finish(conn, claimed["id"], "error", error=str(error))
        return {"refreshed": False, "reason": "error", "error": str(error)}


def run(conn, payload, plugin_dir=None, stash=None):
    """Refresh the snapshot, rebuild the queue and run the streams job."""
    boxes = _boxes(payload, stash)
    if not boxes:
        raise ValueError("no configured source")
    per_page = _int(payload, "per_page", DEFAULT_PER_PAGE, 1, 500)
    recent_days = _int(payload, "recent_days", 0, 0, 3650)
    max_pages = _int(payload, "max_pages", DEFAULT_MAX_PAGES, 1, MAX_MAX_PAGES)
    cutoff = settings_service.cutoff_date(recent_days)

    owned = {"keys": 0, "urls": 0}
    if stash is not None and payload.get("refresh_snapshot", True) is not False:
        known = catalog.replace_owned(conn, {"keys": stash.library_keys()})
        owned = {"keys": known["count"], "urls": known["urls"]}
    queue.targets(
        conn, {"targets": build_targets(boxes, _subscriptions(stash))}
    )

    summary = {"pages": 0, "upserted": 0, "errors": [], "entities": 0}
    for job in (
        {"kind": "recent", "scope": "", "scenes_limit": 0},
        {"kind": "trending", "scope": _preferred_endpoint(boxes, {}), "scenes_limit": 0},
    ):
        part = execute_job(
            conn, job, boxes, per_page, cutoff, max_pages, _subscriptions(stash)
        )
        summary["pages"] += part["pages"]
        summary["upserted"] += part["upserted"]
        summary["errors"].extend(part["errors"])
    summary["owned"] = owned
    summary["images"] = _fetch_images(conn, plugin_dir)
    jobs.heartbeat(conn, source="sync.run")
    return summary
