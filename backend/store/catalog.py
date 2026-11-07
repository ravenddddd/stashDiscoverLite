"""The shadow catalog: one row per (source, box scene), plus its performers.

Views dedupe by `dedupe_key` (the code when the box provides one, otherwise
the source and id), so the same release on two boxes stays two rows here.
"""

import json

from ..services import films as film_service
from ..services import r18
from ..services import urls as url_service
from . import db, fields, urls_store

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
    aliases = fields.string_list(performer.get("aliases"), 20)
    aliases_json = json.dumps(aliases, ensure_ascii=False)
    conn.execute(
        "INSERT INTO box_performers"
        "(endpoint, box_performer_id, name, image, gender, birth_date,"
        " country, aliases_json, updated_at)"
        " VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)"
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
        " aliases_json=CASE WHEN excluded.aliases_json!='[]'"
        "      THEN excluded.aliases_json ELSE box_performers.aliases_json END,"
        " updated_at=excluded.updated_at",
        (
            endpoint,
            performer_id,
            name,
            image,
            gender,
            birth_date,
            country,
            aliases_json,
            now,
        ),
    )


def _upsert_scene(conn, endpoint, scene, now, origin=""):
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

    row = conn.execute(
        "SELECT origin FROM scenes WHERE endpoint=? AND box_scene_id=?",
        (endpoint, scene_id),
    ).fetchone()
    existed = row is not None
    prior = str(row[0] or "") if row else ""
    if _ORIGIN_RANK.get(prior, 0) > _ORIGIN_RANK.get(origin, 0):
        origin = prior

    conn.execute(
        "INSERT INTO scenes"
        "(endpoint, box_scene_id, code, dedupe_key, stash_key, title,"
        " release_date, duration, studio_id, studio_name, details,"
        " production_date, director, images_json, urls_json, tags_json,"
        " first_seen_at, last_seen_at, metadata_at, cover_url, origin)"
        " VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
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
        " cover_url=excluded.cover_url, origin=excluded.origin",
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
            origin,
        ),
    )

    # Identity keys: one row per page this scene points at, plus its own source
    # page. Replaced on every upsert — a URL the source dropped must stop
    # matching, and a stale key would merge films that are no longer linked.
    conn.execute(
        "DELETE FROM scene_urls WHERE endpoint=? AND box_scene_id=?",
        (endpoint, scene_id),
    )
    keys = url_service.scene_keys(endpoint, scene_id, urls)
    conn.executemany(
        "INSERT OR IGNORE INTO scene_urls"
        "(endpoint, box_scene_id, url_key) VALUES(?, ?, ?)",
        [(endpoint, scene_id, key) for key in keys],
    )

    # A decision made before this row was ever synced is held by row key;
    # now that the pages are known, it can answer for the whole film.
    row_key = fields.stash_key(endpoint, scene_id)
    pending = [
        row[0]
        for row in conn.execute(
            "SELECT DISTINCT kind FROM decisions"
            " WHERE key_kind='row' AND key=?",
            (row_key,),
        )
    ]
    for kind in pending:
        conn.executemany(
            "INSERT OR IGNORE INTO decisions"
            "(kind, key_kind, key, raw_url, created_at)"
            " VALUES(?, 'url', ?, '', ?)",
            [(kind, key, now) for key in keys],
        )
        conn.execute(
            "DELETE FROM decisions WHERE key_kind='row' AND kind=? AND key=?",
            (kind, row_key),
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


# Which stream a row came from, strongest first. A row fetched by more than
# one keeps the strongest: "a subscribed entity has it" outranks "it was in a
# ranking", and the feed is read as the first.
_ORIGIN_RANK = {"entity": 3, "recent": 2, "trending": 1, "": 0}


def upsert(conn, payload, _plugin_dir=None):
    endpoint = fields.part(payload, "endpoint")
    scenes = payload.get("scenes")
    if not isinstance(scenes, list):
        raise ValueError("catalog.upsert needs a scenes list")
    origin = fields.optional_text(payload.get("origin"), 20).strip().lower()
    if origin not in _ORIGIN_RANK:
        origin = ""

    now = db.now_ms()
    upserted = 0
    known = 0
    errors = []
    with conn:
        for index, scene in enumerate(scenes[:MAX_PAGE_SCENES]):
            try:
                if _upsert_scene(conn, endpoint, scene, now, origin):
                    known += 1
                upserted += 1
            except Exception as exc:  # one bad row must not lose the page
                errors.append("scene {}: {}".format(index, exc))
        if upserted:
            # New rows can turn a shared URL into a landing page. The hub list
            # is cached, and a stale one merges those rows into one film.
            urls_store.invalidate_hubs(conn)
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
    # `until` is "what has been released". A page ordered newest-first is all
    # pre-orders on a source that lists them, and the feed would come back
    # empty; the filter belongs here, where it still leaves a full page.
    exclude_origin = payload.get("exclude_origin")
    if isinstance(exclude_origin, str) and exclude_origin.strip():
        clauses.append("COALESCE(s.origin, '') <> ?")
        params.append(exclude_origin.strip().lower())
    until = payload.get("until")
    if isinstance(until, str) and until:
        clauses.append(
            "(s.release_date IS NULL OR s.release_date = ''"
            " OR s.release_date <= ?)"
        )
        params.append(until)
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


# ─── films: the same list, one card per release ───────────────────────────
# Grouping has to see every matching row before it can page over films, so the
# candidate set is capped. `truncated` in the response says when it was hit.
MAX_FILM_ROWS = 5000
FILM_LIMIT_MAX = 200


def _row_pairs(conn, sql, rows):
    """Run `sql` over (endpoint, id) pairs in chunks; yields the result rows."""
    for start in range(0, len(rows), _BATCH):
        chunk = rows[start:start + _BATCH]
        conditions = " OR ".join(
            "(endpoint=? AND box_scene_id=?)" for _ in chunk
        )
        params = [value for row in chunk for value in row]
        for result in conn.execute(sql + conditions, params):
            yield result


def _keys_by_row(conn, rows):
    """Each row's URL keys, in the order the rows were given."""
    found = {}
    for endpoint, scene_id, url_key in _row_pairs(
        conn,
        "SELECT endpoint, box_scene_id, url_key FROM scene_urls WHERE ",
        rows,
    ):
        found.setdefault((endpoint, scene_id), []).append(url_key)
    return [found.get((endpoint, scene_id), []) for endpoint, scene_id in rows]


def _cards_for(conn, pairs):
    """The card projection for these rows, keyed by (endpoint, id)."""
    found = {}
    for start in range(0, len(pairs), _BATCH):
        chunk = pairs[start:start + _BATCH]
        conditions = " OR ".join(
            "(s.endpoint=? AND s.box_scene_id=?)" for _ in chunk
        )
        params = [value for row in chunk for value in row]
        for row in conn.execute(_SELECT + " WHERE " + conditions, params):
            found[(row[0], row[1])] = row
    rows = [found[pair] for pair in pairs if pair in found]
    cards = _list_rows(conn, rows)
    return {
        (row[0], row[1]): card for row, card in zip(rows, cards)
    }


def _state(members, owned, decided):
    """The four answers, in order: the library wins, then the decisions.

    Owned is a fact and outranks an intention; wanted and ignored are answers
    to the same question and never coexist on one key.
    """
    if any(member in owned for member in members):
        return "owned"
    kinds = set()
    for member in members:
        kinds |= decided.get(member, set())
    if "ignored" in kinds:
        return "ignored"
    if "wanted" in kinds:
        return "wanted"
    return "none"


def _owned_rows(conn, rows, hubs):
    """The candidate rows whose pages the library already owns.

    Hub keys are ignored here too: the derivation already leaves them out, and
    a key can turn into a hub between one pass and the next.
    """
    owned = set()
    for endpoint, scene_id, url_key in _row_pairs(
        conn,
        "SELECT su.endpoint, su.box_scene_id, su.url_key FROM scene_urls su"
        " JOIN owned_urls o ON o.url_key = su.url_key WHERE ",
        rows,
    ):
        if url_key not in hubs:
            owned.add((endpoint, scene_id))
    return owned


def films(conn, payload, _plugin_dir=None):
    """The list grouped into films: rows that share a URL are one card.

    The card is the group's first row in the list's own order (release date,
    then id), so the same data always renders the same card; the other rows
    come back as `sources`. Paging and `count` are over films, not rows.

    `state` is `owned` when any of the film's rows has a page the library
    holds; wanted and ignored join it once their decisions exist.
    """
    clauses, params = _where(payload)
    where = (" WHERE " + " AND ".join(clauses)) if clauses else ""

    limit = payload.get("limit", 100)
    if not isinstance(limit, int) or limit <= 0:
        limit = 100
    limit = min(limit, FILM_LIMIT_MAX)
    offset = payload.get("offset", 0)
    if not isinstance(offset, int) or offset < 0:
        offset = 0

    rows = conn.execute(
        "SELECT s.endpoint, s.box_scene_id FROM scenes s" + where +
        " ORDER BY s.release_date DESC, s.box_scene_id LIMIT ?",
        params + [MAX_FILM_ROWS + 1],
    ).fetchall()
    truncated = len(rows) > MAX_FILM_ROWS
    rows = rows[:MAX_FILM_ROWS]

    hubs = urls_store.hub_keys(conn) if rows else set()
    groups = film_service.group_rows(_keys_by_row(conn, rows), hubs)
    page = groups[offset:offset + limit]
    representatives = [rows[group[0]] for group in page]
    cards = _cards_for(conn, representatives)
    owned = _owned_rows(conn, rows, hubs) if rows else set()
    decided = urls_store.decision_kinds(conn, rows, hubs) if rows else {}

    out = []
    for group, pair in zip(page, representatives):
        card = cards.get(pair)
        if card is None:  # removed between the two reads
            continue
        members = [rows[index] for index in group]
        out.append({
            "key": "{}:{}".format(pair[0], pair[1]),
            "state": _state(members, owned, decided),
            "sources": [
                {"endpoint": endpoint, "id": scene_id}
                for endpoint, scene_id in members
            ],
            "scene": card,
        })
    return {
        "count": len(groups),
        "films": out,
        "truncated": truncated,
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


def card(conn, endpoint, scene_id):
    """The list projection for one stored row, or None.

    Used by the modal's refresh path: the detail read writes the row and the
    caller gets back exactly what a page would have carried.
    """
    endpoint = (endpoint or "").strip().lower()
    scene_id = (scene_id or "").strip()
    row = conn.execute(
        _SELECT + " WHERE s.endpoint=? AND s.box_scene_id=?",
        (endpoint, scene_id),
    ).fetchone()
    return _list_rows(conn, [row])[0] if row else None


def cards_for(conn, pairs):
    """The card projection for `(endpoint, id)` pairs, keyed by pair."""
    return _cards_for(conn, pairs)


def performer(conn, payload, _plugin_dir=None):
    """One box performer's profile fields, as the sync stored them.

    The panel and the ignore list used to ask the source per performer; these
    are the fields the source answered with, so the read is local now.
    """
    endpoint = fields.part(payload, "endpoint")
    performer_id = fields.text(payload, "performer_id").strip().lower()
    row = conn.execute(
        "SELECT box_performer_id, name, image, gender, birth_date, country,"
        " aliases_json FROM box_performers"
        " WHERE endpoint=? AND box_performer_id=?",
        (endpoint, performer_id),
    ).fetchone()
    if not row:
        return {"performer": None}
    try:
        aliases = json.loads(row[6] or "[]")
    except ValueError:
        aliases = []
    if not isinstance(aliases, list):
        aliases = []
    return {
        "performer": {
            "id": row[0],
            "name": row[1] or "",
            "image": row[2] or "",
            "gender": row[3] or "",
            "birth_date": row[4] or "",
            "country": row[5] or "",
            "aliases": [str(alias) for alias in aliases if alias],
        }
    }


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
            "scene_urls",
            "scenes",
            "box_performers",
            "box_studios",
            "owned_keys",
            "owned_urls",
            "owned_meta",
            "sync_targets",
            "sync_runs",
            "sync_state",
        ):
            conn.execute("DELETE FROM {}".format(table))
    return {"ok": True}


def _set_owned_meta(conn, key, value):
    conn.execute(
        "INSERT INTO owned_meta(key, value) VALUES(?, ?)"
        " ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (key, str(value)),
    )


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
        # The library side of the identity, derived instead of sent: the keys
        # name catalog rows, and those rows already carry their URL keys. A
        # browser upload of every library URL would be megabytes for the same
        # answer.
        #
        # Hub keys are dropped here as well as in grouping: an owned row that
        # lists its series page would otherwise mark every other release on
        # that page as owned (measured on a real library: one owned scene and
        # 191 unrelated films marked).
        conn.execute("DELETE FROM owned_urls")
        hubs = urls_store.hub_keys(conn, now)
        found = conn.execute(
            "SELECT su.url_key, s.box_scene_id"
            " FROM scenes s"
            " JOIN scene_urls su"
            "   ON su.endpoint = s.endpoint"
            "  AND su.box_scene_id = s.box_scene_id"
            " WHERE s.stash_key IN (SELECT key FROM owned_keys)"
            "    OR s.dedupe_key IN (SELECT key FROM owned_keys)"
        ).fetchall()
        conn.executemany(
            "INSERT OR IGNORE INTO owned_urls(url_key, scene_id, updated_at)"
            " VALUES(?, ?, ?)",
            [
                (url_key, scene_id, now)
                for url_key, scene_id in found
                if url_key not in hubs
            ],
        )
        url_count = conn.execute(
            "SELECT COUNT(*) FROM owned_urls"
        ).fetchone()[0]
        _set_owned_meta(conn, "keys", len(cleaned))
        _set_owned_meta(conn, "urls", url_count)
        _set_owned_meta(conn, "updated_at", now)
    return {"count": len(cleaned), "urls": url_count}
