"""The shadow catalog: one row per (source, box scene), plus its performers.

Views dedupe by `dedupe_key` (the code when the box provides one, otherwise
the source and id), so the same release on two boxes stays two rows here.
"""

import json

from ..services import r18
from . import db, fields

DETAIL_CLIP_CHARS = 4000
MAX_PAGE_SCENES = 500
# The box lists a cover followed by community uploads; only the first is a
# cover, and the modal's gallery is the r18 shots, so one is all we keep.
MAX_IMAGES = 1
MAX_TAGS = 40

MAX_URLS = fields.MAX_URLS
# The list response carries what a card draws. The synopsis is clipped because
# the card shows three lines; the modal refetches the full row via
# `catalog.scene`, so nothing is lost by not sending it with every card.
LIST_DETAIL_CHARS = 400
# One IN list per query; keeps below SQLite's bound-parameter limit on old
# builds (999 by default before 3.32).
_BATCH = 400


def _icon_files(conn, urls):
    """The cached file for each of these source URLs, where one exists."""
    wanted = [url for url in dict.fromkeys(urls) if url]
    found = {}
    for start in range(0, len(wanted), _BATCH):
        chunk = wanted[start:start + _BATCH]
        marks = ",".join("?" for _ in chunk)
        for source, rel_path in conn.execute(
            "SELECT source_url, rel_path FROM image_files"
            " WHERE source_url IN ({})".format(marks),
            chunk,
        ):
            if rel_path:
                found[source] = rel_path
    return found



def _upsert_box_performer(conn, endpoint, performer, now):
    if not isinstance(performer, dict):
        return
    performer_id = fields.id_text(performer.get("id"), "performer id")
    name = fields.optional_text(performer.get("name"), 200)
    image = fields.optional_text(performer.get("image"), 500)
    gender = fields.optional_text(performer.get("gender"), 40)
    birth_date = fields.optional_text(performer.get("birth_date"), 20)
    country = fields.optional_text(performer.get("country"), 8)
    conn.execute(
        "INSERT INTO box_performers"
        "(endpoint, box_performer_id, name, image, gender, birth_date,"
        " country, updated_at)"
        " VALUES(?, ?, ?, ?, ?, ?, ?, ?)"
        " ON CONFLICT(endpoint, box_performer_id) DO UPDATE SET"
        " name=CASE WHEN excluded.name!='' THEN excluded.name"
        "      ELSE box_performers.name END,"
        " image=CASE WHEN excluded.image!='' THEN excluded.image"
        "      ELSE box_performers.image END,"
        " gender=CASE WHEN excluded.gender!='' THEN excluded.gender"
        "      ELSE box_performers.gender END,"
        " birth_date=CASE WHEN excluded.birth_date!='' THEN excluded.birth_date"
        "      ELSE box_performers.birth_date END,"
        " country=CASE WHEN excluded.country!='' THEN excluded.country"
        "      ELSE box_performers.country END,"
        " updated_at=excluded.updated_at",
        (endpoint, performer_id, name, image, gender, birth_date, country, now),
    )


def _upsert_scene(conn, endpoint, scene, now):
    if not isinstance(scene, dict):
        raise ValueError("scene must be an object")
    scene_id = fields.id_text(scene.get("id"), "scene id")
    code = fields.optional_text(scene.get("code"), 40).strip()
    studio = scene.get("studio") if isinstance(scene.get("studio"), dict) else {}
    studio_id = fields.optional_text(studio.get("id"), 100)
    studio_name = fields.optional_text(studio.get("name"), 200)
    details = fields.optional_text(scene.get("details"), DETAIL_CLIP_CHARS)
    production_date = fields.optional_text(scene.get("production_date"), 20)
    director = fields.optional_text(scene.get("director"), 200)
    duration = scene.get("duration")
    if not isinstance(duration, (int, float)) or duration <= 0:
        duration = 0
    images = fields.string_list(scene.get("images"), MAX_IMAGES)
    urls = fields.url_list(scene.get("urls"), MAX_URLS)
    tags = fields.tag_list(scene.get("tags"), MAX_TAGS)
    performers = scene.get("performers")
    performers = performers if isinstance(performers, list) else []

    existed = (
        conn.execute(
            "SELECT 1 FROM scenes WHERE endpoint=? AND box_scene_id=?",
            (endpoint, scene_id),
        ).fetchone()
        is not None
    )

    conn.execute(
        "INSERT INTO scenes"
        "(endpoint, box_scene_id, code, dedupe_key, stash_key, title,"
        " release_date, duration, studio_id, studio_name, details,"
        " production_date, director, images_json, urls_json, tags_json,"
        " first_seen_at, last_seen_at, metadata_at, cover_url)"
        " VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        " ON CONFLICT(endpoint, box_scene_id) DO UPDATE SET"
        " code=excluded.code, dedupe_key=excluded.dedupe_key,"
        " stash_key=excluded.stash_key,"
        " title=excluded.title, release_date=excluded.release_date,"
        " duration=excluded.duration,"
        " studio_id=excluded.studio_id, studio_name=excluded.studio_name,"
        " details=excluded.details,"
        " production_date=excluded.production_date,"
        " director=excluded.director,"
        " images_json=excluded.images_json,"
        " urls_json=excluded.urls_json, tags_json=excluded.tags_json,"
        " last_seen_at=excluded.last_seen_at,"
        " metadata_at=excluded.metadata_at,"
        " cover_url=excluded.cover_url",
        (
            endpoint,
            scene_id,
            code,
            fields.dedupe_key(endpoint, scene_id, code),
            fields.stash_key(endpoint, scene_id),
            fields.optional_text(scene.get("title"), 500),
            fields.optional_text(scene.get("release_date"), 20),
            int(duration),
            studio_id,
            studio_name,
            details,
            production_date,
            director,
            json.dumps(images, ensure_ascii=False),
            json.dumps(urls, ensure_ascii=False),
            json.dumps(tags, ensure_ascii=False),
            now,
            now,
            now,
            images[0] if images else "",
        ),
    )

    # No usable source means no gallery, ever: record that on the row so the
    # UI knows before asking. A scene that gains a link goes back to "unknown".
    if r18.r18_json_url(urls):
        conn.execute(
            "UPDATE scenes SET shots_status = ''"
            " WHERE endpoint = ? AND box_scene_id = ?"
            " AND shots_status = 'nosource'",
            (endpoint, scene_id),
        )
    else:
        conn.execute(
            "UPDATE scenes SET shots_status = 'nosource'"
            " WHERE endpoint = ? AND box_scene_id = ?"
            " AND shots_status = ''",
            (endpoint, scene_id),
        )

    conn.execute(
        "DELETE FROM scene_performers WHERE endpoint=? AND box_scene_id=?",
        (endpoint, scene_id),
    )
    for performer in performers:
        if not isinstance(performer, dict):
            continue
        try:
            performer_id = fields.id_text(performer.get("id"), "performer id")
        except ValueError:
            continue
        conn.execute(
            "INSERT OR IGNORE INTO scene_performers"
            "(endpoint, box_scene_id, box_performer_id) VALUES(?, ?, ?)",
            (endpoint, scene_id, performer_id),
        )
        _upsert_box_performer(conn, endpoint, performer, now)

    if studio_id:
        conn.execute(
            "INSERT INTO box_studios(endpoint, box_studio_id, name, image)"
            " VALUES(?, ?, ?, ?)"
            " ON CONFLICT(endpoint, box_studio_id) DO UPDATE SET"
            " name=CASE WHEN excluded.name!='' THEN excluded.name"
            "      ELSE box_studios.name END",
            (endpoint, studio_id, studio_name, ""),
        )

    return existed


def upsert(conn, payload, _plugin_dir=None):
    endpoint = fields.part(payload, "endpoint")
    scenes = payload.get("scenes")
    if not isinstance(scenes, list):
        raise ValueError("catalog.upsert needs a scenes list")

    now = db.now_ms()
    upserted = 0
    known = 0
    errors = []
    with conn:
        for index, scene in enumerate(scenes[:MAX_PAGE_SCENES]):
            try:
                if _upsert_scene(conn, endpoint, scene, now):
                    known += 1
                upserted += 1
            except Exception as exc:  # one bad row must not lose the page
                errors.append("scene {}: {}".format(index, exc))
    if len(scenes) > MAX_PAGE_SCENES:
        errors.append("page truncated to {} scenes".format(MAX_PAGE_SCENES))
    return {"upserted": upserted, "known": known, "errors": errors}


def _where(payload):
    clauses = []
    params = []
    endpoint = payload.get("endpoint")
    if isinstance(endpoint, str) and endpoint:
        clauses.append("s.endpoint = ?")
        params.append(endpoint.strip().lower())
    performer = payload.get("performer")
    if isinstance(performer, str) and performer:
        clauses.append(
            "EXISTS (SELECT 1 FROM scene_performers sp"
            " WHERE sp.endpoint=s.endpoint"
            " AND sp.box_scene_id=s.box_scene_id"
            " AND sp.box_performer_id=?)"
        )
        params.append(performer.strip().lower())
    studio = payload.get("studio")
    if isinstance(studio, str) and studio:
        clauses.append("s.studio_id = ?")
        params.append(studio.strip().lower())
    since = payload.get("since")
    if isinstance(since, str) and since:
        clauses.append("s.release_date >= ?")
        params.append(since)
    if payload.get("missing_only") is True:
        clauses.append(
            "NOT EXISTS (SELECT 1 FROM owned_keys o WHERE o.key = s.stash_key)"
        )
        clauses.append(
            "NOT EXISTS (SELECT 1 FROM owned_keys o WHERE o.key = s.dedupe_key)"
        )
    return clauses, params


_SELECT = (
    "SELECT s.endpoint, s.box_scene_id, s.code, s.dedupe_key, s.title,"
    " s.release_date, s.duration, s.studio_id, s.studio_name, s.details,"
    " s.production_date, s.director,"
    " s.images_json, s.urls_json, s.tags_json,"
    " s.first_seen_at, s.last_seen_at, s.shots_status,"
    " COALESCE(f.rel_path, '')"
    " FROM scenes s"
    " LEFT JOIN image_files f ON f.source_url = s.cover_url"
)


_SELECT_PERFORMERS = (
    "SELECT sp.endpoint, sp.box_scene_id, sp.box_performer_id,"
    " COALESCE(bp.name, ''), COALESCE(bp.image, ''), COALESCE(bp.gender, ''),"
    " COALESCE(bp.birth_date, ''), COALESCE(bp.country, ''),"
    " COALESCE(f.rel_path, '')"
    " FROM scene_performers sp"
    " LEFT JOIN box_performers bp"
    "   ON bp.endpoint=sp.endpoint"
    "  AND bp.box_performer_id=sp.box_performer_id"
    " LEFT JOIN image_files f ON f.source_url = bp.image"
)


def _tags(row):
    return [
        tag if isinstance(tag, dict) else {"id": "", "name": str(tag)}
        for tag in json.loads(row[14] or "[]")
    ]


def _cover_local(row):
    return (row[18] if len(row) > 18 else "") or ""


def _scene_base(row):
    return {
        "endpoint": row[0],
        "id": row[1],
        "code": row[2],
        "dedupe_key": row[3],
        "title": row[4],
        "release_date": row[5],
        "duration": row[6] or 0,
        "studio": {"id": row[7] or "", "name": row[8] or ""},
        "details": row[9],
        "production_date": row[10] or "",
        "director": row[11] or "",
        "images": json.loads(row[12] or "[]"),
        "urls": fields.url_list(json.loads(row[13] or "[]"), MAX_URLS),
        "tags": _tags(row),
        "first_seen_at": row[15],
        "last_seen_at": row[16],
        "shots_status": row[17] or "",
        "cover_local": _cover_local(row),
        "performers": [],
    }


def _list_base(row):
    """The card's fields only; the modal reads the rest from catalog.scene."""
    details = row[9]
    if not isinstance(details, str):
        details = "" if details is None else str(details)
    return {
        "id": row[1],
        "code": row[2],
        "title": row[4],
        "release_date": row[5],
        "duration": row[6] or 0,
        "studio": {"id": row[7] or "", "name": row[8] or ""},
        "details": details[:LIST_DETAIL_CHARS],
        "images": json.loads(row[12] or "[]"),
        "tags": _tags(row),
        "shots_status": row[17] or "",
        "cover_local": _cover_local(row),
        "performers": [],
    }


def _attach_performers(conn, scenes, endpoints, slim=False):
    """All performers for the page in a handful of queries, not one per row.

    `endpoints` runs parallel to `scenes` (the list projection does not carry
    the endpoint). One query per endpoint — a page usually has one — each keyed
    by scene id so the `scene_performers` primary key does the work. `slim`
    drops the fields only the modal's performer card reads.
    """
    by_endpoint = {}
    for scene, endpoint in zip(scenes, endpoints):
        by_endpoint.setdefault(endpoint, []).append(scene["id"])
    buckets = {}
    for endpoint, ids in by_endpoint.items():
        for start in range(0, len(ids), _BATCH):
            chunk = ids[start:start + _BATCH]
            marks = ",".join("?" for _ in chunk)
            for item in conn.execute(
                _SELECT_PERFORMERS
                + " WHERE sp.endpoint=? AND sp.box_scene_id IN ({})".format(marks)
                + " ORDER BY sp.box_scene_id, sp.box_performer_id",
                [endpoint] + chunk,
            ):
                performer = {
                    "id": item[2],
                    "name": item[3],
                    "image": item[4],
                }
                if not slim:
                    performer["gender"] = item[5]
                    performer["birth_date"] = item[6]
                    performer["country"] = item[7]
                performer["image_local"] = item[8] or ""
                buckets.setdefault((item[0], item[1]), []).append(performer)
    for scene, endpoint in zip(scenes, endpoints):
        scene["performers"] = buckets.get((endpoint, scene["id"]), [])


def _scene_rows(conn, rows):
    scenes = [_scene_base(row) for row in rows]
    if not scenes:
        return scenes

    # Site icons: one lookup for the whole page, then assigned per URL. The
    # key is present on every URL of a scene that has any icon, which is what
    # the per-row version did.
    icons = [
        url.get("icon")
        for scene in scenes
        for url in scene["urls"]
        if url.get("icon")
    ]
    local = _icon_files(conn, icons)
    for scene in scenes:
        urls = scene["urls"]
        if not any(url.get("icon") for url in urls):
            continue
        for url in urls:
            url["icon_local"] = local.get(url.get("icon", ""), "")

    _attach_performers(conn, scenes, [row[0] for row in rows])
    return scenes


def _list_rows(conn, rows):
    """The list projection: the card's fields, batched like the full read."""
    scenes = [_list_base(row) for row in rows]
    if scenes:
        _attach_performers(
            conn, scenes, [row[0] for row in rows], slim=True
        )
    return scenes


def query(conn, payload, _plugin_dir=None):
    clauses, params = _where(payload)
    where = (" WHERE " + " AND ".join(clauses)) if clauses else ""

    limit = payload.get("limit", 100)
    if not isinstance(limit, int) or limit <= 0:
        limit = 100
    limit = min(limit, 500)
    offset = payload.get("offset", 0)
    if not isinstance(offset, int) or offset < 0:
        offset = 0

    count = conn.execute(
        "SELECT COUNT(*) FROM scenes s" + where, params
    ).fetchone()[0]
    rows = conn.execute(
        _SELECT + where +
        " ORDER BY s.release_date DESC, s.box_scene_id"
        " LIMIT ? OFFSET ?",
        params + [limit, offset],
    ).fetchall()

    return {
        "count": count,
        "scenes": _list_rows(conn, rows),
    }


def scene(conn, payload, _plugin_dir=None):
    """One scene with everything the modal shows, for a catalog-only open."""
    endpoint = fields.part(payload, "endpoint")
    scene_id = fields.text(payload, "scene_id").strip()
    row = conn.execute(
        _SELECT + " WHERE s.endpoint=? AND s.box_scene_id=?",
        (endpoint, scene_id),
    ).fetchone()
    return {"scene": (_scene_rows(conn, [row])[0] if row else None)}


def remove(conn, payload, _plugin_dir=None):
    """Remove specific catalog rows (used by tests and cleanup tools).

    Unlike `catalog.clear`, this leaves every other source and scene alone:
    `payload = {"endpoint": "...", "scenes": ["id", ...]}`.
    """
    endpoint = fields.part(payload, "endpoint").strip().lower()
    scenes = payload.get("scenes")
    if not endpoint or not isinstance(scenes, list):
        raise ValueError("catalog.remove needs an endpoint and a scenes list")
    ids = [str(item) for item in scenes if str(item)]
    if not ids:
        return {"removed": 0}
    placeholders = ",".join("?" for _ in ids)
    removed = 0
    with conn:
        for table, column in (
            ("scene_performers", "box_scene_id"),
            ("scenes", "box_scene_id"),
        ):
            cursor = conn.execute(
                "DELETE FROM {} WHERE endpoint = ? AND {} IN ({})".format(
                    table, column, placeholders
                ),
                [endpoint] + ids,
            )
            if table == "scenes":
                removed = cursor.rowcount
    return {"removed": removed}


def clear(conn, _payload=None, _plugin_dir=None):
    """Drop the catalog and its bookkeeping; decisions are untouched."""
    with conn:
        for table in (
            "scene_performers",
            "scenes",
            "box_performers",
            "box_studios",
            "owned_keys",
            "sync_targets",
            "sync_runs",
            "sync_state",
        ):
            conn.execute("DELETE FROM {}".format(table))
    return {"ok": True}


def replace_owned(conn, payload, _plugin_dir=None):
    keys = payload.get("keys")
    if not isinstance(keys, list):
        raise ValueError("catalog.replace_owned needs a keys list")
    now = db.now_ms()
    cleaned = []
    seen = set()
    for key in keys:
        if not isinstance(key, str):
            continue
        value = key.strip().lower()
        if value and value not in seen:
            seen.add(value)
            cleaned.append((value, now))
    with conn:
        conn.execute("DELETE FROM owned_keys")
        conn.executemany(
            "INSERT INTO owned_keys(key, updated_at) VALUES(?, ?)", cleaned
        )
    return {"count": len(cleaned)}
