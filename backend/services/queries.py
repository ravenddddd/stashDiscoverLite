"""Source queries and the row mapping both crawls share.

The clone puts every source request on the server, so the query shape lives
here instead of in the browser: one `SceneQueryInput` builder and one mapper
from the box's nested answer to the flat row `catalog.upsert` stores.

stash-box takes the criteria flat, beside `sort`/`direction`/`page`; wrapping
them in Stash's `scene_filter` answers 422.
"""

PER_PAGE = 100


def scene_input(kind, target_id, page, per_page, cutoff=None, ids=None,
                released_before=None):
    """The query for one stream page.

    `kind` is `trend`, `latest`, `entity:performer` or `entity:studio`.
    `released_before` adds `date LESS_THAN <date>`; the count of an entity's
    released scenes uses it (tomorrow, so today still counts).
    """
    query = {
        "sort": "TRENDING" if kind == "trend" else "DATE",
        "direction": "DESC",
        "page": page,
        "per_page": per_page,
    }
    if kind.startswith("entity:"):
        entity = kind.split(":", 1)[1]
        value = [str(item) for item in ids] if ids else [target_id]
        criterion = {"value": value, "modifier": "INCLUDES"}
        if entity == "studio":
            query["studios"] = criterion
        elif entity == "tag":
            query["tags"] = criterion
        else:
            query["performers"] = criterion
    if cutoff:
        query["date"] = {"value": cutoff, "modifier": "GREATER_THAN"}
    if released_before:
        query["date"] = {
            "value": released_before,
            "modifier": "LESS_THAN",
        }
    return query


def catalog_rows(page):
    """The box's page reduced to the row shape `catalog.upsert` stores."""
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
                # The page-only fields: `SCENE_FIELDS` asks for them, so the
                # catalog can store a full profile on every crawl. The marker
                # is what tells the store the selection was requested, even
                # when every extra happens to be empty.
                "profile_seen": True,
                "disambiguation": performer.get("disambiguation"),
                "ethnicity": performer.get("ethnicity"),
                "hair_color": performer.get("hair_color"),
                "eye_color": performer.get("eye_color"),
                "height": performer.get("height"),
                "band_size": performer.get("band_size"),
                "cup_size": performer.get("cup_size"),
                "waist_size": performer.get("waist_size"),
                "hip_size": performer.get("hip_size"),
                "breast_type": performer.get("breast_type"),
                "career_start_year": performer.get("career_start_year"),
                "career_end_year": performer.get("career_end_year"),
                "death_date": performer.get("death_date"),
                "tattoos": performer.get("tattoos") or [],
                "piercings": performer.get("piercings") or [],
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
                    "image": (
                        next(
                            (
                                (image or {}).get("url")
                                for image in (
                                    (scene.get("studio") or {}).get("images")
                                    or []
                                )
                                if (image or {}).get("url")
                            ),
                            "",
                        )
                    ),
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
