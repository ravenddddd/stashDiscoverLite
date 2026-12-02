"""The catalog: one row per (source, box scene). A row is a card.

There is no URL identity and no cross-source merge (v20): the same release on
two sources is two rows, and a decision made on one does not answer for the
other. `stash_key` is the ownership key, computed at write time so
"missing only" is an index lookup.

Every read here is local. The only function that talks to a source is
`ops/streams.py`, because a source request is an operation, not a table read.
"""

import datetime
import json
import os

from ..services import images as image_service
from ..services import scrapers
from . import db, fields, profiles, search, shuffle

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


def _today():
    return datetime.date.today().isoformat()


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


def _live_local(conn, root, rel_paths):
    """The cached-file paths whose file is really there.

    A ledger row can outlive its file — a cleared cache directory, a database
    restored without one. A read that is about to hand such a path to the
    browser drops the row instead, so the card falls back to the source URL
    and the prefetch asks for the image again. This is where that gets fixed:
    a read is the one moment the lie matters.
    """
    live = set()
    dead = []
    for rel_path in rel_paths:
        if not rel_path or rel_path in live or rel_path in dead:
            continue
        if os.path.exists(os.path.join(root, rel_path)):
            live.add(rel_path)
        else:
            dead.append(rel_path)
    if dead:
        conn.executemany(
            "DELETE FROM image_files WHERE rel_path=?",
            [(path,) for path in dead],
        )
        conn.commit()
    return live


def _image_fields(scene):
    """The (owner, key) pairs on one scene that may hold a cached path."""
    yield scene, "cover_local"
    studio = scene.get("studio")
    if isinstance(studio, dict):
        yield studio, "image_local"
    for performer in scene.get("performers") or []:
        if isinstance(performer, dict):
            yield performer, "image_local"
    for url in scene.get("urls") or []:
        if isinstance(url, dict):
            yield url, "icon_local"


def _verify_images(conn, plugin_dir, scenes):
    """Blank the cached paths this read cannot serve, and drop their rows."""
    if not plugin_dir or not scenes:
        return scenes
    holders = [pair for scene in scenes for pair in _image_fields(scene)]
    root = image_service.asset_root(plugin_dir)
    live = _live_local(conn, root, [holder.get(key) for holder, key in holders])
    for holder, key in holders:
        value = holder.get(key)
        if value and value not in live:
            holder[key] = ""
    return scenes


def verify_performer_images(conn, plugin_dir, performers):
    """The same check for a performer list (the ranking's cards)."""
    if not plugin_dir or not performers:
        return performers
    rows = [item for item in performers if isinstance(item, dict)]
    if not rows:
        return performers
    root = image_service.asset_root(plugin_dir)
    live = _live_local(conn, root, [item.get("image_local") for item in rows])
    for item in rows:
        value = item.get("image_local")
        if value and value not in live:
            item["image_local"] = ""
    return performers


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
    # A scene query asks for the performer page's fields too, so every crawl
    # leaves a full profile behind (see services/queries.catalog_rows). The
    # marker keeps a hand-built row from claiming an empty profile is fresh.
    seen = performer.get("profile_seen") is True
    extra = profiles.extras_of(performer) if seen else {}
    profile_json = json.dumps(extra, ensure_ascii=False) if extra else ""
    profile_at = now if seen else 0
    conn.execute(
        "INSERT INTO box_performers"
        "(endpoint, box_performer_id, name, image, gender, birth_date,"
        " country, aliases_json, updated_at, profile_json, profile_at)"
        " VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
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
        " updated_at=excluded.updated_at,"
        " profile_json=CASE WHEN ? THEN excluded.profile_json"
        "      ELSE box_performers.profile_json END,"
        " profile_at=CASE WHEN ? THEN excluded.profile_at"
        "      ELSE box_performers.profile_at END",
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
            profile_json,
            profile_at,
            1 if seen else 0,
            1 if seen else 0,
        ),
    )


def _upsert_scene(conn, endpoint, scene, now, plugin_dir=""):
    if not isinstance(scene, dict):
        raise ValueError("scene must be an object")
    scene_id = fields.id_text(scene.get("id"), "scene id")
    code = fields.optional_text(scene.get("code"), 40).strip()
    studio = scene.get("studio") if isinstance(scene.get("studio"), dict) else {}
    studio_id = fields.optional_text(studio.get("id"), 100)
    studio_name = fields.optional_text(studio.get("name"), 200)
    studio_image = fields.optional_text(studio.get("image"), 500)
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
        "SELECT box_scene_id FROM scenes WHERE endpoint=? AND box_scene_id=?",
        (endpoint, scene_id),
    ).fetchone()
    existed = row is not None

    conn.execute(
        "INSERT INTO scenes"
        "(endpoint, box_scene_id, code, stash_key, title, release_date,"
        " duration, studio_id, studio_name, details, production_date,"
        " director, images_json, urls_json, tags_json, cover_url)"
        " VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        " ON CONFLICT(endpoint, box_scene_id) DO UPDATE SET"
        " code=excluded.code, stash_key=excluded.stash_key,"
        " title=excluded.title, release_date=excluded.release_date,"
        " duration=excluded.duration,"
        " studio_id=excluded.studio_id, studio_name=excluded.studio_name,"
        " details=excluded.details,"
        " production_date=excluded.production_date,"
        " director=excluded.director,"
        " images_json=excluded.images_json,"
        " urls_json=excluded.urls_json, tags_json=excluded.tags_json,"
        " cover_url=excluded.cover_url",
        (
            endpoint,
            scene_id,
            code,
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
            images[0] if images else "",
        ),
    )

    # No shots rule matches means no gallery, ever: record that on the row so
    # the UI knows before asking. A scene that gains a matching link goes back
    # to "unknown".
    has_source = scrapers.has_shots_source(plugin_dir or "", urls)
    if has_source:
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

    # Tags keep their JSON on the row (the card shows them) and an indexed
    # link here, so a subscribed tag can be read like a performer. The links
    # are rebuilt like the performers': a tag the source has dropped must stop
    # answering the tag filter, the tag counts and the tag pages.
    conn.execute(
        "DELETE FROM scene_tags WHERE endpoint=? AND box_scene_id=?",
        (endpoint, scene_id),
    )
    for tag in tags:
        tag_id = str(tag.get("id") or "").strip()
        if not tag_id:
            continue
        conn.execute(
            "INSERT OR IGNORE INTO scene_tags"
            "(endpoint, box_scene_id, box_tag_id) VALUES(?, ?, ?)",
            (endpoint, scene_id, tag_id),
        )

    if studio_id:
        conn.execute(
            "INSERT INTO box_studios(endpoint, box_studio_id, name, image)"
            " VALUES(?, ?, ?, ?)"
            " ON CONFLICT(endpoint, box_studio_id) DO UPDATE SET"
            " name=CASE WHEN excluded.name!='' THEN excluded.name"
            "      ELSE box_studios.name END,"
            " image=CASE WHEN excluded.image!='' THEN excluded.image"
            "      ELSE box_studios.image END",
            (endpoint, studio_id, studio_name, studio_image),
        )

    return existed


def upsert(conn, payload, _plugin_dir=None, stash=None):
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
                if _upsert_scene(
                    conn, endpoint, scene, now, _plugin_dir or ""
                ):
                    known += 1
                upserted += 1
            except Exception as exc:  # one bad row must not lose the page
                errors.append("scene {}: {}".format(index, exc))
    if len(scenes) > MAX_PAGE_SCENES:
        errors.append("page truncated to {} scenes".format(MAX_PAGE_SCENES))
    # Query-planner statistics follow the writes instead of a settings button:
    # `optimize` is a cheap check and only runs ANALYZE where it pays.
    if upserted:
        try:
            conn.execute("PRAGMA optimize")
        except Exception:
            pass
    return {"upserted": upserted, "known": known, "errors": errors}


def _where(payload):
    """The read filters every view shares (`catalog.scenes`)."""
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
    # Scenes the target shares with the reader's followed performers: the
    # target is in the scene (the `performer` clause above), and at least one
    # other followed performer is too. The performer page's co-starred tab
    # reads this; the co list aggregates the same pairs.
    co_ids = payload.get("co_performer_ids")
    if isinstance(co_ids, list):
        co = [
            str(item).strip().lower()
            for item in co_ids
            if str(item).strip()
        ]
        target = str(payload.get("performer") or "").strip().lower()
        if co and target:
            marks = ",".join("?" for _ in co)
            clauses.append(
                "EXISTS (SELECT 1 FROM scene_performers spc"
                " WHERE spc.endpoint=s.endpoint"
                " AND spc.box_scene_id=s.box_scene_id"
                " AND spc.box_performer_id IN ({})"
                " AND spc.box_performer_id <> ?)".format(marks)
            )
            params.extend([*co, target])
        else:
            # No followed performer can co-star: the list is empty, not the
            # whole filmography.
            clauses.append("0")
    tag = payload.get("tag")
    if isinstance(tag, str) and tag:
        clauses.append(
            "EXISTS (SELECT 1 FROM scene_tags st"
            " WHERE st.endpoint=s.endpoint"
            " AND st.box_scene_id=s.box_scene_id"
            " AND st.box_tag_id=?)"
        )
        params.append(tag.strip().lower())
    # The reader's own ignores. A subscribed/ignored entity is one custom
    # field on the library record, mirrored into `entity_states` by the read
    # that asked for it (`ops/entities.py`); an ignored column drops the row
    # here, so every list — the entity pages, the tab, the streams — agrees.
    clauses.append(
        "NOT EXISTS (SELECT 1 FROM scene_performers sp"
        " JOIN entity_states i ON i.endpoint = sp.endpoint"
        "  AND i.kind = 'performer' AND i.box_id = sp.box_performer_id"
        " WHERE sp.endpoint = s.endpoint"
        "  AND sp.box_scene_id = s.box_scene_id AND i.state = 'ignored')"
    )
    clauses.append(
        "NOT EXISTS (SELECT 1 FROM entity_states i"
        " WHERE i.endpoint = s.endpoint AND i.kind = 'studio'"
        "  AND i.box_id = s.studio_id AND i.state = 'ignored')"
    )
    clauses.append(
        "NOT EXISTS (SELECT 1 FROM scene_tags st"
        " JOIN entity_states i ON i.endpoint = st.endpoint"
        "  AND i.kind = 'tag' AND i.box_id = st.box_tag_id"
        " WHERE st.endpoint = s.endpoint"
        "  AND st.box_scene_id = s.box_scene_id AND i.state = 'ignored')"
    )
    # The subscription scope: the caller resolved the followed entities into
    # box ids, and a row matches when it has one of the performers, is from one
    # of the studios, or carries one of the tags. Empty lists mean "nothing
    # followed" — no row.
    performer_ids = payload.get("performer_ids")
    studio_ids = payload.get("studio_ids")
    tag_ids = payload.get("tag_ids")
    if (
        isinstance(performer_ids, list)
        or isinstance(studio_ids, list)
        or isinstance(tag_ids, list)
    ):
        parts = []
        args = []
        performers = [
            str(item).strip().lower()
            for item in (performer_ids or [])
            if str(item).strip()
        ]
        studios = [
            str(item).strip().lower()
            for item in (studio_ids or [])
            if str(item).strip()
        ]
        tags = [
            str(item).strip().lower()
            for item in (tag_ids or [])
            if str(item).strip()
        ]
        if performers:
            marks = ",".join("?" for _ in performers)
            parts.append(
                "EXISTS (SELECT 1 FROM scene_performers sp"
                " WHERE sp.endpoint=s.endpoint"
                " AND sp.box_scene_id=s.box_scene_id"
                " AND sp.box_performer_id IN ({}) )".format(marks)
            )
            args.extend(performers)
        if studios:
            marks = ",".join("?" for _ in studios)
            parts.append("s.studio_id IN ({})".format(marks))
            args.extend(studios)
        if tags:
            marks = ",".join("?" for _ in tags)
            parts.append(
                "EXISTS (SELECT 1 FROM scene_tags st"
                " WHERE st.endpoint=s.endpoint"
                " AND st.box_scene_id=s.box_scene_id"
                " AND st.box_tag_id IN ({}) )".format(marks)
            )
            args.extend(tags)
        clauses.append("(" + " OR ".join(parts) + ")" if parts else "0")
        params.extend(args)
    since = payload.get("since")
    if isinstance(since, str) and since:
        clauses.append("s.release_date >= ?")
        params.append(since)
    until = payload.get("until")
    if isinstance(until, str) and until:
        clauses.append(
            "(s.release_date IS NULL OR s.release_date = ''"
            " OR s.release_date <= ?)"
        )
        params.append(until)
    # "Has been released": a row without a date is not dated yet, so it does
    # not count (the "include upcoming" toggle shows it instead).
    if payload.get("released_only") is True:
        today = payload.get("today")
        today = today if isinstance(today, str) and today else _today()
        clauses.append(
            "s.release_date IS NOT NULL AND s.release_date <> ''"
            " AND s.release_date <= ?"
        )
        params.append(today)
    # The release window as a set: released is a date up to today, upcoming
    # is a later date or none. The legacy flag below answers older callers.
    release_states = payload.get("release_states")
    if isinstance(release_states, list) and release_states:
        allowed = [
            str(item).strip().lower()
            for item in release_states
            if str(item or "").strip()
        ]
        allowed = [
            state
            for state in allowed
            if state in ("released", "upcoming")
        ]
        if allowed and set(allowed) != {"released", "upcoming"}:
            today = payload.get("today")
            today = today if isinstance(today, str) and today else _today()
            marks = ",".join("?" for _ in allowed)
            clauses.append(
                "CASE WHEN (s.release_date IS NULL OR s.release_date = ''"
                " OR s.release_date > ?) THEN 'upcoming' ELSE 'released' END"
                " IN (" + marks + ")"
            )
            params.append(today)
            params.extend(allowed)
    elif payload.get("released_only") is True:
        today = payload.get("today")
        today = today if isinstance(today, str) and today else _today()
        clauses.append(
            "s.release_date IS NOT NULL AND s.release_date <> ''"
            " AND s.release_date <= ?"
        )
        params.append(today)
    if payload.get("missing_only") is True:
        clauses.append(
            "NOT EXISTS (SELECT 1 FROM owned_keys o WHERE o.key = s.stash_key)"
        )
    # The scene state as a set: wanted, ignored, or normal when neither
    # decision. The set is the whole decision filter; the legacy flags below
    # answer the older callers that send them.
    states = payload.get("decision_states")
    allowed_states = []
    if isinstance(states, list) and states:
        allowed_states = [
            str(item).strip().lower()
            for item in states
            if str(item or "").strip()
        ]
        allowed_states = [
            state
            for state in allowed_states
            if state in ("normal", "wanted", "ignored")
        ]
    if allowed_states:
        if set(allowed_states) != {"normal", "wanted", "ignored"}:
            marks = ",".join("?" for _ in allowed_states)
            clauses.append(
                # Spaced comparison: `catalog.scenes` finds the hidden-ignored
                # clause by the exact `d.kind='ignored'` text.
                "CASE WHEN EXISTS (SELECT 1 FROM decisions d"
                " WHERE d.key = s.stash_key AND d.kind = 'wanted')"
                " THEN 'wanted'"
                " WHEN EXISTS (SELECT 1 FROM decisions d"
                " WHERE d.key = s.stash_key AND d.kind = 'ignored')"
                " THEN 'ignored' ELSE 'normal' END IN (" + marks + ")"
            )
            params.extend(allowed_states)
    else:
        if payload.get("include_ignored") is not True:
            clauses.append(
                "NOT EXISTS (SELECT 1 FROM decisions d"
                " WHERE d.kind='ignored' AND d.key = s.stash_key)"
            )
        if payload.get("only_wanted") is True:
            clauses.append(
                "EXISTS (SELECT 1 FROM decisions d"
                " WHERE d.kind='wanted' AND d.key = s.stash_key)"
            )
        # The "normal" view: neither list, which is what remains once both
        # intentions are excluded. `only_wanted` above is the opposite
        # question.
        if payload.get("exclude_wanted") is True:
            clauses.append(
                "NOT EXISTS (SELECT 1 FROM decisions d"
                " WHERE d.kind='wanted' AND d.key = s.stash_key)"
            )
        if payload.get("only_ignored") is True:
            clauses.append(
                "EXISTS (SELECT 1 FROM decisions d"
                " WHERE d.kind='ignored' AND d.key = s.stash_key)"
            )
    # The filter dialog's criteria. They are local filters over stored rows,
    # so the caller only sends them for a cache-only read; on a source read
    # they would narrow a page the source filled without knowing about them.
    from . import criteria as criteria_filter

    parts, args = criteria_filter.clauses(payload.get("criteria"))
    clauses.extend(parts)
    params.extend(args)
    return clauses, params


_SELECT = (
    "SELECT s.endpoint, s.box_scene_id, s.code, s.title,"
    " s.release_date, s.duration, s.studio_id, s.studio_name, s.details,"
    " s.production_date, s.director,"
    " s.images_json, s.urls_json, s.tags_json,"
    " s.shots_status,"
    " COALESCE(f.rel_path, ''), COALESCE(bs.image, ''),"
    " COALESCE(fs.rel_path, '')"
    " FROM scenes s"
    " LEFT JOIN image_files f ON f.source_url = s.cover_url"
    " LEFT JOIN box_studios bs ON bs.endpoint = s.endpoint"
    "  AND bs.box_studio_id = s.studio_id"
    " LEFT JOIN image_files fs ON fs.source_url = bs.image"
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
        for tag in json.loads(row[13] or "[]")
    ]


def _cover_local(row):
    return (row[15] if len(row) > 15 else "") or ""


def _studio(row):
    return {
        "id": row[6] or "",
        "name": row[7] or "",
        "image": (row[16] if len(row) > 16 else "") or "",
        "image_local": (row[17] if len(row) > 17 else "") or "",
    }


def _scene_base(row):
    return {
        "endpoint": row[0],
        "id": row[1],
        "key": fields.stash_key(row[0], row[1]),
        "code": row[2],
        "title": row[3],
        "release_date": row[4],
        "duration": row[5] or 0,
        "studio": _studio(row),
        "details": row[8],
        "production_date": row[9] or "",
        "director": row[10] or "",
        "images": json.loads(row[11] or "[]"),
        "urls": fields.url_list(json.loads(row[12] or "[]"), MAX_URLS),
        "tags": _tags(row),
        "shots_status": row[14] or "",
        "cover_local": _cover_local(row),
        "performers": [],
    }


def _list_base(row):
    """The card's fields only; the modal reads the rest from catalog.scene."""
    details = row[8]
    if not isinstance(details, str):
        details = "" if details is None else str(details)
    return {
        "endpoint": row[0],
        "id": row[1],
        "key": fields.stash_key(row[0], row[1]),
        "code": row[2],
        "title": row[3],
        "release_date": row[4],
        "duration": row[5] or 0,
        "studio": _studio(row),
        "details": details[:LIST_DETAIL_CHARS],
        "images": json.loads(row[11] or "[]"),
        "tags": _tags(row),
        "shots_status": row[14] or "",
        "cover_local": _cover_local(row),
        "performers": [],
    }


def _attach_performers(conn, scenes, endpoints):
    """All performers for the page in a handful of queries, not one per row.

    `endpoints` runs parallel to `scenes` (the list projection does not carry
    the endpoint). One query per endpoint — a page usually has one — each keyed
    by scene id so the `scene_performers` primary key does the work.

    The card projection keeps `gender` and `country` too: the Discover page's
    co-star cards draw the gender icon and the country flag from the same
    scene rows, and they are a few bytes each.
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
                    "gender": item[5],
                    "birth_date": item[6],
                    "country": item[7],
                    "image_local": item[8] or "",
                }
                buckets.setdefault((item[0], item[1]), []).append(performer)
    for scene, endpoint in zip(scenes, endpoints):
        scene["performers"] = buckets.get((endpoint, scene["id"]), [])


def _scene_rows(conn, rows):
    scenes = [_scene_base(row) for row in rows]
    if not scenes:
        return scenes

    # Site icons: one lookup for the whole page, then assigned per URL.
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
        _attach_performers(conn, scenes, [row[0] for row in rows])
    return scenes


def states(conn, scenes):
    """Attach `state` to each card: owned, ignored, wanted or none.

    One query per fact for the whole page; the page is at most a few hundred
    keys and every lookup is a primary-key hit.
    """
    keys = [fields.stash_key(row["endpoint"], row["id"]) for row in scenes]
    states = {key: "none" for key in keys}
    for start in range(0, len(keys), _BATCH):
        chunk = keys[start:start + _BATCH]
        marks = ",".join("?" for _ in chunk)
        for key in conn.execute(
            "SELECT key FROM owned_keys WHERE key IN ({})".format(marks), chunk
        ):
            states[key[0]] = "owned"
        for key, kind in conn.execute(
            "SELECT key, kind FROM decisions WHERE key IN ({})"
            " ORDER BY created_at".format(marks),
            chunk,
        ):
            # Owned outranks an intention; wanted and ignored never coexist.
            if states.get(key) == "owned":
                continue
            states[key] = "ignored" if kind == "ignored" else "wanted"
    for row, key in zip(scenes, keys):
        row["state"] = states.get(key, "none")
    return scenes


def count_entity(conn, endpoint, kind, target_ids):
    """Rows stored for one entity's id set, with no filter of any kind.

    The ids are the entity's links on one source: a local tag may carry
    several stash-box tags, and its list is their union. This is the number
    "the store holds the whole list" is judged by, so it must be comparable
    with the source's own count: a released/owned/decision filter would make
    it smaller for reasons that have nothing to do with coverage.
    """
    values = (
        target_ids if isinstance(target_ids, list) else [target_ids]
    )
    ids = [
        str(item or "").strip().lower()
        for item in values
        if str(item or "").strip()
    ]
    if not ids:
        return 0
    marks = ",".join("?" for _ in ids)
    if kind == "performer":
        clause = (
            "EXISTS (SELECT 1 FROM scene_performers sp"
            " WHERE sp.endpoint = s.endpoint"
            " AND sp.box_scene_id = s.box_scene_id"
            " AND sp.box_performer_id IN (" + marks + "))"
        )
    elif kind == "studio":
        clause = "s.studio_id IN (" + marks + ")"
    elif kind == "tag":
        clause = (
            "EXISTS (SELECT 1 FROM scene_tags st"
            " WHERE st.endpoint = s.endpoint"
            " AND st.box_scene_id = s.box_scene_id"
            " AND st.box_tag_id IN (" + marks + "))"
        )
    else:
        return 0
    row = conn.execute(
        "SELECT COUNT(*) FROM scenes s WHERE s.endpoint = ? AND " + clause,
        [str(endpoint or "").strip().lower()] + ids,
    ).fetchone()
    return int(row[0] if row else 0)


def count_existing(conn, endpoint, scene_ids):
    """How many of `scene_ids` are already stored for this endpoint."""
    ids = [str(item) for item in scene_ids or [] if str(item or "").strip()]
    if not ids:
        return 0
    marks = ",".join("?" for _ in ids)
    row = conn.execute(
        "SELECT COUNT(*) FROM scenes WHERE endpoint = ?"
        " AND box_scene_id IN ({})".format(marks),
        [str(endpoint or "").strip().lower()] + ids,
    ).fetchone()
    return int(row[0] if row else 0)


def _shuffled_rows(conn, where, params, limit, offset, seed, direction):
    """One page of the filtered rows in the seeded shuffle.

    The key set is read first (the filters have already narrowed it), ranked
    in Python and sliced; the page's rows are then fetched by key and put
    back in that order. The shuffle stays a list-wide one: paging never
    re-ranks a window.
    """
    keys = [
        (row[0], row[1])
        for row in conn.execute(
            "SELECT s.endpoint, s.box_scene_id FROM scenes s" + where,
            params,
        )
    ]
    keys = shuffle.order_keys(keys, seed, direction == "DESC")
    page = keys if limit is None else keys[offset:offset + limit]
    if not page:
        return []
    placeholders = ", ".join(["(?, ?)"] * len(page))
    args = [value for pair in page for value in pair]
    found = {}
    for row in conn.execute(
        _SELECT
        + " WHERE (s.endpoint, s.box_scene_id) IN (VALUES "
        + placeholders
        + ")",
        args,
    ):
        found[(row[0], row[1])] = row
    return [found[key] for key in page if key in found]


def scene_filter(payload):
    """The shared scene filters as SQL clauses and parameters.

    `catalog.scenes` applies these to the card read; the performers page's
    aggregation filters its scenes with the same clauses, so "which scenes are
    in the list" cannot differ between the films list and its performers.
    """
    return _where(payload)


def scenes(conn, payload, plugin_dir=None):
    """The local read every view shares: one card per row, newest first."""
    clauses, params = _where(payload)
    # The free-text search: every term must match one of the catalog's text
    # fields or an entity it carries (see `search.clause`).
    search.apply(clauses, params, payload.get("q"))
    # A "newest" view served from the store is the newest window the source
    # pages stored, not the whole catalog: `newest_rows` caps the list to the
    # first N rows of its own order (`catalog.stream` passes the stored pages
    # for a cache-only read). The cap applies after the filters, so a
    # released-only list still starts at its newest released row.
    newest_rows = payload.get("newest_rows")
    window = (
        newest_rows
        if isinstance(newest_rows, int) and newest_rows >= 0
        else None
    )
    where = (" WHERE " + " AND ".join(clauses)) if clauses else ""

    limit = payload.get("limit", 100)
    if not isinstance(limit, int):
        limit = 100
    if limit <= 0:
        limit = None  # the whole result, for a fully scanned entity
    else:
        limit = min(limit, 5000)
    offset = payload.get("offset", 0)
    if not isinstance(offset, int) or offset < 0:
        offset = 0

    # One scan answers both numbers. The decision-ignore clause has no
    # placeholders, so it moves into a CASE and the base query keeps every
    # other clause; "matched" is the same list without that one filter, which
    # is what `hidden_ignored` is the difference of. A second COUNT would
    # evaluate the performer/tag/decision EXISTS joins all over again.
    ignore_hidden = (
        payload.get("include_ignored") is not True
        and payload.get("only_ignored") is not True
    )
    ignored_clause = None
    counted = clauses
    if ignore_hidden:
        counted = []
        for clause in clauses:
            if "d.kind='ignored'" in clause:
                ignored_clause = clause
            else:
                counted.append(clause)
    matched = None
    if ignored_clause is not None:
        counted_where = (
            " WHERE " + " AND ".join(counted) if counted else ""
        )
        matched, count = conn.execute(
            "SELECT COUNT(*),"
            " COALESCE(SUM(CASE WHEN " + ignored_clause
            + " THEN 1 ELSE 0 END), 0)"
            " FROM scenes s" + counted_where,
            params,
        ).fetchone()
    else:
        count = conn.execute(
            "SELECT COUNT(*) FROM scenes s" + where, params
        ).fetchone()[0]
    count = int(count or 0)
    matched = int(matched) if matched is not None else None
    # The window is the list's reach: `newest_rows` says how many rows the
    # stored pages cover. The page never reads past it, and the index stops
    # there too.
    page_limit = limit
    if window is not None:
        count = min(int(count), window)
        remaining = max(0, window - offset)
        page_limit = (
            remaining if page_limit is None else min(page_limit, remaining)
        )

    # The list's order. The key names a column (or the decision join); the
    # direction is applied to it alone. Unmarked rows and empty text values go
    # last either way. The default is the feed's newest-first date order.
    sort = str(payload.get("sort") or "date").strip().lower()
    direction = "ASC" if str(
        payload.get("direction") or "desc"
    ).strip().lower() == "asc" else "DESC"
    join = ""
    if sort == "marked":
        join = (
            " LEFT JOIN (SELECT key, MAX(created_at) AS marked_at"
            " FROM decisions GROUP BY key) dm ON dm.key = s.stash_key"
        )
        order = (
            " ORDER BY dm.marked_at IS NULL, dm.marked_at "
            + direction
            + ", s.release_date DESC, s.box_scene_id"
        )
    elif sort == "duration":
        order = (
            " ORDER BY s.duration "
            + direction
            + ", s.release_date DESC, s.box_scene_id"
        )
    elif sort in ("studio", "code", "title"):
        column = {
            "studio": "s.studio_name",
            "code": "s.code",
            "title": "s.title",
        }[sort]
        order = (
            " ORDER BY ({0} IS NULL OR {0} = '') ASC, {0} {1},"
            " s.release_date DESC, s.box_scene_id".format(column, direction)
        )
    elif sort in ("tag_count", "performer_count"):
        table = "scene_tags" if sort == "tag_count" else "scene_performers"
        order = (
            " ORDER BY (SELECT COUNT(*) FROM " + table + " x"
            " WHERE x.endpoint = s.endpoint"
            " AND x.box_scene_id = s.box_scene_id) "
            + direction
            + ", s.release_date DESC, s.box_scene_id"
        )
    elif sort == "random":
        # Handled below: the shuffle is ranked in Python (see `shuffle`).
        order = " ORDER BY s.box_scene_id"
    elif sort == "date":
        order = (
            " ORDER BY s.release_date " + direction + ", s.box_scene_id"
        )
    else:
        order = " ORDER BY s.release_date DESC, s.box_scene_id"
    if sort == "random":
        rows = _shuffled_rows(
            conn,
            where,
            params,
            page_limit,
            offset,
            payload.get("seed"),
            direction,
        )
    else:
        sql = _SELECT + join + where + order
        if page_limit is None:
            rows = conn.execute(sql, params).fetchall()
        else:
            rows = conn.execute(
                sql + " LIMIT ? OFFSET ?", params + [page_limit, offset]
            ).fetchall()

    # How many rows the ignore filter took out of this view. It is a count,
    # not a list: the UI says "N hidden" and offers the toggle.
    hidden_ignored = 0
    if matched is not None:
        if window is not None:
            matched = min(matched, window)
        hidden_ignored = max(0, matched - count)

    return {
        "count": count,
        "hidden_ignored": hidden_ignored,
        "scenes": states(
            conn, _verify_images(conn, plugin_dir, _list_rows(conn, rows))
        ),
    }


def scene(conn, payload, plugin_dir=None):
    """One scene with everything the modal shows, for a catalog-only open."""
    endpoint = fields.part(payload, "endpoint")
    scene_id = fields.text(payload, "scene_id").strip()
    row = conn.execute(
        _SELECT + " WHERE s.endpoint=? AND s.box_scene_id=?",
        (endpoint, scene_id),
    ).fetchone()
    return {
        "scene": (
            _verify_images(conn, plugin_dir, _scene_rows(conn, [row]))[0]
            if row
            else None
        )
    }


def card(conn, endpoint, scene_id, plugin_dir=None):
    """The list projection for one stored row, or None."""
    endpoint = (endpoint or "").strip().lower()
    scene_id = (scene_id or "").strip()
    row = conn.execute(
        _SELECT + " WHERE s.endpoint=? AND s.box_scene_id=?",
        (endpoint, scene_id),
    ).fetchone()
    return (
        _verify_images(conn, plugin_dir, _list_rows(conn, [row]))[0]
        if row
        else None
    )


def cards_for(conn, pairs, plugin_dir=None):
    """The card projection for `(endpoint, id)` pairs, keyed by pair."""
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
    cards = _verify_images(conn, plugin_dir, _list_rows(conn, rows))
    return {(row[0], row[1]): card for row, card in zip(rows, cards)}


def performer(conn, payload, _plugin_dir=None):
    """One box performer's profile fields, as the sync stored them."""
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


def cached_performers(conn, payload, plugin_dir=None):
    """The performers the stored scenes carry, by how many scenes carry them.

    A cached read: no source request. The scene clauses are the cached films
    list's own (`_where`), so "which scenes are cached" and "who is in them"
    answer with the same rows. The search is over the performer's name and
    aliases; the gender and library switches are the page's.
    """
    endpoint = fields.part(payload, "endpoint").strip().lower()
    if not endpoint:
        raise ValueError("catalog.cached_performers needs an endpoint")
    payload = dict(payload, endpoint=endpoint)
    clauses, params = _where(payload)
    for term in search.terms(payload.get("q")):
        like = "%" + term + "%"
        clauses.append("(bp.name LIKE ? OR bp.aliases_json LIKE ?)")
        params.extend([like, like])
    where = (" WHERE " + " AND ".join(clauses)) if clauses else ""
    limit = payload.get("limit", 2000)
    if not isinstance(limit, int):
        limit = 2000
    if limit <= 0:
        # A caller that wants the whole list (the paged performers read)
        # asks for 0; the wire default stays a bounded page.
        limit = None
    else:
        limit = min(limit, 5000)
    sql = (
        "SELECT sp.box_performer_id, COALESCE(bp.name, ''),"
        " COALESCE(bp.image, ''), COALESCE(bp.gender, ''),"
        " COALESCE(bp.birth_date, ''), COALESCE(bp.country, ''),"
        " COALESCE(f.rel_path, ''),"
        " COUNT(DISTINCT sp.box_scene_id) AS scene_count,"
        " MAX(s.release_date)"
        " FROM scenes s"
        " JOIN scene_performers sp"
        "   ON sp.endpoint = s.endpoint"
        "  AND sp.box_scene_id = s.box_scene_id"
        " LEFT JOIN box_performers bp"
        "   ON bp.endpoint = sp.endpoint"
        "  AND bp.box_performer_id = sp.box_performer_id"
        " LEFT JOIN image_files f ON f.source_url = bp.image"
        + where
        + " GROUP BY sp.box_performer_id, bp.name, bp.image, bp.gender,"
        " bp.birth_date, bp.country, f.rel_path"
        " ORDER BY scene_count DESC, bp.name COLLATE NOCASE ASC"
    )
    if limit is None:
        rows = conn.execute(sql, params).fetchall()
    else:
        rows = conn.execute(sql + " LIMIT ?", [*params, limit]).fetchall()
    performers = [
        {
            "id": row[0],
            "name": row[1],
            "image": fields.image_url(row[2], endpoint),
            "gender": row[3],
            "birth_date": row[4],
            "country": row[5],
            "image_local": row[6],
            "scene_count": int(row[7]),
            "newest": row[8] or "",
        }
        for row in rows
    ]
    return verify_performer_images(conn, plugin_dir, performers)


def remove(conn, payload, _plugin_dir=None):
    """Remove catalog rows (used by tests and cleanup tools).

    Two forms: an explicit `scenes` list, or one entity (`performer` or
    `studio`) — every stored scene it appears in, plus its stream state, so a
    later read starts over from the source instead of answering from rows that
    are no longer there.
    """
    endpoint = fields.part(payload, "endpoint").strip().lower()
    if not endpoint:
        raise ValueError("catalog.remove needs an endpoint")
    entity = _remove_entity(payload)
    if entity is not None:
        kind, box_id = entity
        ids = _entity_scene_ids(conn, endpoint, kind, box_id)
        removed = _remove_scenes(conn, endpoint, ids)
        stream = "entity:{}:{}".format(kind, box_id)
        with conn:
            conn.execute(
                "DELETE FROM stream_state WHERE endpoint = ? AND stream = ?",
                (endpoint, stream),
            )
        return {"removed": removed, "stream": stream}
    scenes_in = payload.get("scenes")
    if not isinstance(scenes_in, list):
        raise ValueError("catalog.remove needs a scenes list or an entity")
    ids = [str(item) for item in scenes_in if str(item)]
    return {"removed": _remove_scenes(conn, endpoint, ids)}


def _remove_entity(payload):
    """`(kind, id)` from a `performer`/`studio`/`tag` payload, or None."""
    for kind in ("performer", "studio", "tag"):
        value = payload.get(kind)
        if isinstance(value, str) and value.strip():
            return kind, value.strip()
    return None


def _entity_scene_ids(conn, endpoint, kind, box_id):
    """The scene ids one entity is stored against."""
    if kind == "studio":
        rows = conn.execute(
            "SELECT box_scene_id FROM scenes WHERE endpoint = ? AND studio_id = ?",
            (endpoint, box_id),
        )
    elif kind == "tag":
        rows = conn.execute(
            "SELECT DISTINCT box_scene_id FROM scene_tags"
            " WHERE endpoint = ? AND box_tag_id = ?",
            (endpoint, box_id),
        )
    else:
        rows = conn.execute(
            "SELECT DISTINCT box_scene_id FROM scene_performers"
            " WHERE endpoint = ? AND box_performer_id = ?",
            (endpoint, box_id),
        )
    return [row[0] for row in rows]


def _remove_scenes(conn, endpoint, ids):
    """Delete the scenes, their performer links and their ranking rows."""
    removed = 0
    with conn:
        for start in range(0, len(ids), _BATCH):
            chunk = ids[start:start + _BATCH]
            if not chunk:
                continue
            placeholders = ",".join("?" for _ in chunk)
            for table, column in (
                ("scene_performers", "box_scene_id"),
                ("scene_tags", "box_scene_id"),
                ("trend", "scene_id"),
                ("scenes", "box_scene_id"),
            ):
                cursor = conn.execute(
                    "DELETE FROM {} WHERE endpoint = ? AND {} IN ({})".format(
                        table, column, placeholders
                    ),
                    [endpoint] + chunk,
                )
                if table == "scenes":
                    removed += cursor.rowcount
    return removed


def refresh_owned(conn, keys):
    """Make the library mirror match `keys`.

    `keys` are `<endpoint>:<box scene id>` strings; the library's own codes no
    longer participate (v20: owned means "this source's link is in the
    library"). The write is a diff, not a rewrite: the mirror is rebuilt on
    every missing read, and deleting/reinserting tens of thousands of
    unchanged rows each time would be both slow and needlessly journaled.
    """
    cleaned = []
    seen = set()
    for key in keys:
        if not isinstance(key, str):
            continue
        value = key.strip().lower()
        if value and value not in seen:
            seen.add(value)
            cleaned.append(value)
    existing = {
        row[0] for row in conn.execute("SELECT key FROM owned_keys")
    }
    wanted = set(cleaned)
    removed = existing - wanted
    added = wanted - existing
    if removed or added:
        with conn:
            if removed:
                conn.executemany(
                    "DELETE FROM owned_keys WHERE key=?", [(k,) for k in removed]
                )
            if added:
                conn.executemany(
                    "INSERT OR IGNORE INTO owned_keys(key) VALUES(?)",
                    [(k,) for k in added],
                )
    return {"count": len(wanted), "added": len(added), "removed": len(removed)}


def replace_owned(conn, payload, _plugin_dir=None):
    keys = payload.get("keys")
    if not isinstance(keys, list):
        raise ValueError("catalog.replace_owned needs a keys list")
    return refresh_owned(conn, keys)


# The three entity kinds the filter dialog picks from, and the tables each
# one joins through to reach the stored scenes.
ENTITY_KINDS = {
    "performers": (
        "JOIN scene_performers x ON x.endpoint = s.endpoint"
        " AND x.box_scene_id = s.box_scene_id",
        "JOIN box_performers b ON b.endpoint = x.endpoint"
        " AND b.box_performer_id = x.box_performer_id",
        "x.box_performer_id",
        "b.aliases_json",
    ),
    "studios": (
        "",
        "JOIN box_studios b ON b.endpoint = s.endpoint"
        " AND b.box_studio_id = s.studio_id",
        "s.studio_id",
        None,
    ),
    "tags": (
        "JOIN scene_tags x ON x.endpoint = s.endpoint"
        " AND x.box_scene_id = s.box_scene_id",
        "JOIN box_tags b ON b.endpoint = x.endpoint"
        " AND b.box_tag_id = x.box_tag_id",
        "x.box_tag_id",
        "b.aliases_json",
    ),
}


def entities(conn, payload, _plugin_dir=None):
    """The stored performers, studios or tags a filter picker offers.

    Stash's own picker queries its library. This one answers from the catalog,
    because a scene row's link is a box id: the ids the filter compares must
    be the ids the row carries, and a local performer id would match nothing.

    Ordered by how many stored scenes carry the entity, which is what makes
    the top of an unfiltered list useful; a search narrows by name and aliases
    first. `count` is the whole endpoint's stored scenes, not the filtered
    list's — the picker is a chooser, not a result count.
    """
    kind = str(payload.get("kind") or "performers").strip().lower()
    spec = ENTITY_KINDS.get(kind)
    if spec is None:
        raise ValueError("catalog.entities got an unknown kind: " + kind)
    link, join, id_column, aliases = spec

    # An absent endpoint is "every source", not an error: the films views hold
    # no source until the reader picks one.
    endpoint = fields.text(payload, "endpoint", required=False).strip().lower()
    limit = payload.get("limit", 200)
    if not isinstance(limit, int) or limit <= 0:
        limit = 200
    limit = min(limit, 1000)

    # The scene filters the list is showing, so the picker offers the
    # entities of *these* rows — Stash's own picker queries the filtered list
    # the same way. Without this the section lists the whole catalog.
    clauses, params = _where(payload)
    if endpoint:
        clauses.append("s.endpoint = ?")
        params.append(endpoint)

    # The list's own window. A feed is not the whole catalog: "latest" lists
    # the stored pages of the newest window and "trend" the ranking's rows, so
    # a picker over a feed offers the entities of those rows — a performer
    # cached by some filmography elsewhere is not on this page.
    stream = str(payload.get("stream") or "").strip().lower()
    if stream == "trend":
        clauses.append(
            "EXISTS (SELECT 1 FROM trend t WHERE t.endpoint = s.endpoint"
            " AND t.scene_id = s.box_scene_id)"
        )
    elif stream in ("latest", "newest"):
        row = conn.execute(
            "SELECT pages FROM stream_state WHERE endpoint=? AND stream=?",
            (endpoint, "latest"),
        ).fetchone()
        pages = int(row[0]) if row and row[0] else 0
        if pages:
            clauses.append(
                "s.box_scene_id IN (SELECT x.box_scene_id FROM scenes x"
                " WHERE x.endpoint = s.endpoint"
                " ORDER BY x.release_date DESC, x.box_scene_id LIMIT ?)"
            )
            params.append(pages * 100)

    if kind == "tags":
        # A tag's name rides in the scene row's own `tags_json`; `box_tags`
        # only fills in when a tag page has been opened, so joining it drops
        # every tag the reader has never visited. The tag list is read out of
        # the rows themselves, one entry per id, and the search runs over the
        # name the row carries.
        tag_id = "json_extract(j.value, '$.id')"
        tag_name = "json_extract(j.value, '$.name')"
        for term in search.terms(payload.get("q")):
            clauses.append("COALESCE(" + tag_name + ", '') LIKE ?")
            params.append("%" + term + "%")
        clauses.append(tag_id + " IS NOT NULL AND " + tag_id + " <> ''")
        where = " WHERE " + " AND ".join(clauses)
        sql = (
            "SELECT " + tag_id + " AS tag_id,"
            " COALESCE(" + tag_name + ", '') AS name,"
            " COUNT(DISTINCT s.box_scene_id) AS scene_count"
            " FROM scenes s, json_each(s.tags_json) j"
            + where
            + " GROUP BY tag_id, name"
            " ORDER BY scene_count DESC, name COLLATE NOCASE ASC LIMIT ?"
        )
        rows = conn.execute(sql, [*params, limit]).fetchall()
        return [
            {"id": row[0], "name": row[1], "count": int(row[2])}
            for row in rows
        ]

    for term in search.terms(payload.get("q")):
        like = "%" + term + "%"
        if aliases:
            clauses.append("(b.name LIKE ? OR " + aliases + " LIKE ?)")
            params.extend([like, like])
        else:
            clauses.append("b.name LIKE ?")
            params.append(like)
    clauses.append(id_column + " IS NOT NULL AND " + id_column + " <> ''")
    where = " WHERE " + " AND ".join(clauses)

    sql = (
        "SELECT " + id_column + ", COALESCE(b.name, ''),"
        " COUNT(DISTINCT s.box_scene_id) AS scene_count"
        " FROM scenes s "
        + link
        + " "
        + join
        + where
        + " GROUP BY " + id_column + ", b.name"
        " ORDER BY scene_count DESC, b.name COLLATE NOCASE ASC LIMIT ?"
    )
    rows = conn.execute(sql, [*params, limit]).fetchall()
    return [
        {"id": row[0], "name": row[1], "count": int(row[2])} for row in rows
    ]
