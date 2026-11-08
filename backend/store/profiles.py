"""The performer page's extended profile.

Cards only need name, portrait, gender, birth date, country and aliases, and
those are refreshed by every scene crawl. The rest — ethnicity, colours,
height, measurements, career — is fetched once, when the reader opens the
performer's page, and kept here as JSON: nothing filters on it, so a dozen
columns would buy nothing.
"""

import json

from . import db, fields

# A source edit to these fields is rare; a week is a cheap bound on staleness.
TTL_MS = 7 * 24 * 60 * 60 * 1000

EXTRA_KEYS = (
    "ethnicity",
    "hair_color",
    "eye_color",
    "height",
    "band_size",
    "cup_size",
    "waist_size",
    "hip_size",
    "breast_type",
    "career_start_year",
    "career_end_year",
    "disambiguation",
    "tattoos",
    "piercings",
)


def _basics(row):
    if not row:
        return None
    try:
        aliases = json.loads(row[5] or "[]")
    except ValueError:
        aliases = []
    return {
        "id": row[0],
        "name": row[1] or "",
        "image": row[2] or "",
        "gender": row[3] or "",
        "birth_date": row[4] or "",
        "aliases": [str(alias) for alias in aliases if alias],
        "country": row[6] or "",
    }


def load(conn, endpoint, performer_id):
    """The stored basics, the extra profile and when it was fetched."""
    row = conn.execute(
        "SELECT box_performer_id, name, image, gender, birth_date,"
        " aliases_json, country, profile_json, profile_at"
        " FROM box_performers WHERE endpoint=? AND box_performer_id=?",
        (endpoint, performer_id),
    ).fetchone()
    if not row:
        return {"performer": None, "profile": {}, "at": 0}
    performer = _basics(row[:7])
    try:
        profile = json.loads(row[7] or "{}")
    except ValueError:
        profile = {}
    if not isinstance(profile, dict):
        profile = {}
    if performer is not None:
        performer.update(profile)
    return {"performer": performer, "profile": profile, "at": int(row[8] or 0)}


def save(conn, endpoint, performer_id, data, now=None):
    """Store one source answer: the basics and the extra fields."""
    now = db.now_ms() if now is None else now
    extra = {
        key: data.get(key)
        for key in EXTRA_KEYS
        if data.get(key) not in (None, "")
    }
    aliases = fields.string_list(data.get("aliases"), 40)
    images = data.get("images") or []
    image = ""
    if isinstance(images, list) and images and isinstance(images[0], dict):
        image = str(images[0].get("url") or "")
    with conn:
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
            " birth_date=CASE WHEN excluded.birth_date!=''"
            "      THEN excluded.birth_date ELSE box_performers.birth_date END,"
            " country=CASE WHEN excluded.country!='' THEN excluded.country"
            "      ELSE box_performers.country END,"
            " aliases_json=CASE WHEN excluded.aliases_json!='[]'"
            "      THEN excluded.aliases_json ELSE box_performers.aliases_json END,"
            " updated_at=excluded.updated_at,"
            " profile_json=excluded.profile_json,"
            " profile_at=excluded.profile_at",
            (
                endpoint,
                performer_id,
                fields.optional_text(data.get("name"), 200),
                image,
                fields.optional_text(data.get("gender"), 40),
                fields.optional_text(data.get("birth_date"), 20),
                fields.optional_text(data.get("country"), 8),
                json.dumps(aliases, ensure_ascii=False),
                now,
                json.dumps(extra, ensure_ascii=False) if extra else "",
                now,
            ),
        )
    return load(conn, endpoint, performer_id)
