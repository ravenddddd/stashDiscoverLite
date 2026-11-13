"""Import one completed download: pick its file, scan it, link and fill it.

The reader pushed a known stash-box scene, so the import knows exactly what
the file is supposed to be. It does not scan a folder blindly:

1. the folder is translated from the downloader's mount into Stash's
   configured library spelling (`/downloads/sdl-A` -> `data/sdl-A`);
2. the videos under it are listed and probed with the same ffprobe Stash uses;
3. the one whose duration matches the box row is chosen — ads and extras are
   never scanned, and a file that does not agree is never linked;
4. only that file goes through Stash's own `metadataScan`, with the reader's
   saved scan settings, and the scene it produced receives the box metadata
   (missing fields only) plus the stash-box link.

It runs in the heartbeat, never as a Stash job: the job queue is serial, so a
job that waits for the scan it just queued would deadlock.
"""

import base64
import datetime
import os
import subprocess
import time

from .. import log
from ..store import catalog, db, downloads

SCAN_TIMEOUT_SECONDS = 600
DURATION_SLACK_SECONDS = 5
DURATION_SLACK_RATIO = 0.02
DEFAULT_VIDEO_EXTENSIONS = (
    "m4v",
    "mp4",
    "mov",
    "wmv",
    "avi",
    "mpg",
    "mpeg",
    "rmvb",
    "rm",
    "flv",
    "asf",
    "mkv",
    "webm",
    "f4v",
)
SCAN_FLAGS = (
    "rescan",
    "scanGenerateCovers",
    "scanGeneratePreviews",
    "scanGenerateImagePreviews",
    "scanGenerateSprites",
    "scanGeneratePhashes",
    "scanGenerateImagePhashes",
    "scanGenerateThumbnails",
    "scanGenerateClipPreviews",
)
# Stash's own UI fallback when no scan defaults are stored.
SCAN_FALLBACK = {"scanGenerateCovers": True}
GENERATE_FLAGS = (
    "covers",
    "sprites",
    "previews",
    "imagePreviews",
    "phashes",
    "imagePhashes",
    "imageThumbnails",
    "clipPreviews",
    "markers",
    "markerImagePreviews",
    "markerScreenshots",
    "transcodes",
    "interactiveHeatmapsSpeeds",
)
GENDERS = {
    "MALE",
    "FEMALE",
    "TRANSGENDER_MALE",
    "TRANSGENDER_FEMALE",
    "NON_BINARY",
    "INTERSEX",
}


# ─── Paths ────────────────────────────────────────────────────────────────


def _split_key(scene_key):
    at = str(scene_key or "").rfind(":")
    if at <= 0:
        return "", ""
    return scene_key[:at], scene_key[at + 1 :]


def _iso_now():
    return datetime.datetime.now(datetime.timezone.utc).strftime(
        "%Y-%m-%dT%H:%M:%SZ"
    )


def _norm_path(path):
    return str(path or "").replace("\\", "/").rstrip("/")


def map_path(path, mapping):
    """Translates a downloader path into the path Stash scans.

    `mapping` is a `(from, to)` prefix pair; either empty means no mapping.
    A prefix only matches on a path boundary, so `/download` never rewrites
    `/downloads-old`.
    """
    source, target = (mapping or ("", ""))
    source = str(source or "").strip().rstrip("/\\")
    target = str(target or "").strip().rstrip("/\\")
    text = str(path or "")
    if not source or not target or not text:
        return text
    lowered = text.lower()
    head = source.lower()
    if lowered != head and not (
        lowered.startswith(head + "/") or lowered.startswith(head + "\\")
    ):
        return text
    return target + text[len(source) :]


STASHES_QUERY = "query{configuration{general{stashes{path}}}}"


def stash_paths(stash):
    """The library paths as Stash names them (`data`, or an absolute one)."""
    try:
        data = stash.graphql(STASHES_QUERY) or {}
    except Exception:  # noqa: BLE001 - the caller treats it as "unknown"
        return []
    config = (data.get("configuration") or {}).get("general") or {}
    return [
        str((item or {}).get("path") or "").strip()
        for item in config.get("stashes") or []
    ]


def library_path(path, stashes):
    """Whether `path` is named the way Stash's scan accepts it.

    A library configured with a relative path (`data`) rejects an absolute
    path even when it names the same folder — Stash logs "not in the
    configured stash paths" and scans nothing. The only reliable spelling is
    the configured one, so the import takes the folder as it is and checks it
    against the configured strings; a path under none of them cannot be
    scanned at all.
    """
    text = str(path or "").strip().rstrip("/\\")
    if not text:
        return ""
    for configured in stashes or []:
        head = str(configured or "").strip().rstrip("/\\")
        if not head:
            continue
        if (
            text == head
            or text.startswith(head + "/")
            or text.startswith(head + "\\")
        ):
            return text
    return ""


# ─── Media ────────────────────────────────────────────────────────────────


def _config_node(stash, query):
    try:
        data = stash.graphql(query) or {}
    except Exception:  # noqa: BLE001 - defaults answer instead
        return {}
    return (data.get("configuration") or {}).get("general") or {}


def video_extensions(stash):
    node = _config_node(stash, "query{configuration{general{videoExtensions}}}")
    extensions = [
        str(item).strip().lower()
        for item in node.get("videoExtensions") or []
        if str(item or "").strip()
    ]
    return tuple(extensions) or DEFAULT_VIDEO_EXTENSIONS


def system_info(stash):
    """Stash's working directory and its resolved ffprobe binary."""
    try:
        data = stash.graphql(
            "query{systemStatus{workingDir ffprobePath}}"
        ) or {}
    except Exception:  # noqa: BLE001 - the fallbacks answer instead
        return {}
    return data.get("systemStatus") or {}


def ffprobe_binary(stash, info=None):
    info = info if info is not None else system_info(stash)
    resolved = str(info.get("ffprobePath") or "").strip()
    if resolved:
        return resolved
    node = _config_node(stash, "query{configuration{general{ffprobePath}}}")
    return str(node.get("ffprobePath") or "").strip() or "ffprobe"


def filesystem_path(path, working_dir):
    """A library-relative path as a real path this process can open.

    Stash resolves a relative library path against its working directory; the
    heartbeat runs with its own cwd (the plugin directory), so the same string
    would point somewhere else here.
    """
    text = str(path or "")
    if not text or os.path.isabs(text) or not working_dir:
        return text
    return os.path.join(str(working_dir), text)


def probe_duration(ffprobe, path):
    """The file's duration in seconds, or None when it cannot be read."""
    try:
        result = subprocess.run(
            [
                ffprobe,
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(path),
            ],
            capture_output=True,
            text=True,
            timeout=30,
        )
    except Exception:  # noqa: BLE001 - a missing probe is a fallback, not a crash
        return None
    if result.returncode != 0:
        return None
    try:
        value = float(str(result.stdout or "").strip())
    except ValueError:
        return None
    return value if value > 0 else None


def videos(folder, extensions):
    """Every video file under the folder, with its size, largest first."""
    out = []
    for root, _dirs, names in os.walk(folder):
        for name in names:
            extension = name.rsplit(".", 1)[-1].lower() if "." in name else ""
            if extension not in extensions:
                continue
            path = os.path.join(root, name)
            try:
                size = os.path.getsize(path)
            except OSError:
                size = 0
            out.append({"path": path, "size": size})
    out.sort(key=lambda item: item["size"], reverse=True)
    return out


def duration_ok(expected, actual):
    """True/False, or None when either side has no duration to compare."""
    expected = int(float(expected or 0))
    actual = int(round(float(actual or 0)))
    if expected <= 0 or actual <= 0:
        return None
    slack = max(DURATION_SLACK_SECONDS, expected * DURATION_SLACK_RATIO)
    return abs(expected - actual) <= slack


def pick_main(entries, expected):
    """The one file the box row's duration names, or (None, reason)."""
    if int(float(expected or 0)) <= 0:
        # Without a duration there is nothing to verify against; guessing by
        # size would link an ad to the scene sooner or later.
        return None, "no duration"
    pool = [
        entry
        for entry in entries or []
        if entry.get("duration")
        and duration_ok(expected, entry.get("duration")) is True
    ]
    if len(pool) == 1:
        return pool[0], ""
    if not pool:
        return None, "no match"
    return None, "no match ({} candidates)".format(len(pool))


# ─── Scanning ─────────────────────────────────────────────────────────────


def _defaults(stash, section, flags):
    query = "query{configuration{defaults{" + section + "{"
    query += " ".join(flags)
    query += "}}}}"
    try:
        data = stash.graphql(query) or {}
    except Exception:  # noqa: BLE001 - the fallbacks answer instead
        data = {}
    return (
        ((data.get("configuration") or {}).get("defaults") or {}).get(section)
        or {}
    )


def scan_flags(stash):
    """The reader's saved scan settings, with Stash's own UI fallback."""
    node = _defaults(stash, "scan", SCAN_FLAGS)
    return {
        flag: bool(node.get(flag, SCAN_FALLBACK.get(flag, False)))
        for flag in SCAN_FLAGS
    }


def generate_flags(stash):
    """The reader's saved generate settings; empty when nothing is selected."""
    node = _defaults(stash, "generate", GENERATE_FLAGS)
    return {flag: True for flag in GENERATE_FLAGS if node.get(flag) is True}


def _scan(stash, paths, flags):
    payload = dict(flags)
    payload["paths"] = [str(path) for path in paths]
    data = stash.graphql(
        "mutation($input:ScanMetadataInput!){metadataScan(input:$input)}",
        {"input": payload},
    )
    job_id = (data or {}).get("metadataScan")
    if not job_id:
        raise RuntimeError("scan was not queued")
    return job_id


def _wait_scan(stash, job_id):
    started = time.time()
    while time.time() - started < SCAN_TIMEOUT_SECONDS:
        data = stash.graphql(
            "query($id:ID!){findJob(input:{id:$id}){status error}}",
            {"id": str(job_id)},
        )
        job = (data or {}).get("findJob") or {}
        status = str(job.get("status") or "")
        if status == "FINISHED":
            return
        if status in ("FAILED", "CANCELLED", "STOPPING"):
            raise RuntimeError(
                "scan " + status.lower() + ": " + str(job.get("error") or "")
            )
        time.sleep(1.0)
    raise RuntimeError("scan did not finish in time")


SCENE_FIELDS = (
    "id title code details date urls studio{id} performers{id} tags{id} "
    "stash_ids{endpoint stash_id updated_at} files{path duration size}"
)


def scenes_under(stash, path):
    data = stash.graphql(
        "query($p:String!){findScenes(scene_filter:{path:{value:$p,"
        "modifier:INCLUDES}},filter:{per_page:100}){scenes{"
        + SCENE_FIELDS
        + "}}}",
        {"p": str(path)},
    )
    return ((data or {}).get("findScenes") or {}).get("scenes") or []


def scene_for(scenes, paths):
    """The scene that owns one of `paths`."""
    wanted = {_norm_path(path) for path in paths}
    for scene in scenes or []:
        for item in scene.get("files") or []:
            if _norm_path(item.get("path")) in wanted:
                return scene
    return None


# ─── Metadata ─────────────────────────────────────────────────────────────


def _first_url(images):
    for item in images or []:
        url = str((item or {}).get("url") or "").strip()
        if url:
            return url
    return ""


def _aliases(values, name):
    clean = []
    for value in values or []:
        text = str(value or "").strip()
        if text and text.lower() != str(name or "").strip().lower():
            clean.append(text)
    return clean


ENTITY_SPEC = {
    "performer": (
        "PerformerFilterType",
        "performer_filter",
        "findPerformers",
        "performers",
    ),
    "studio": ("StudioFilterType", "studio_filter", "findStudios", "studios"),
    "tag": ("TagFilterType", "tag_filter", "findTags", "tags"),
}


def _entity_query(kind):
    type_name, field, root, items = ENTITY_SPEC[kind]
    return (
        "query($f:"
        + type_name
        + "){"
        + root
        + "(filter:{per_page:1},"
        + field
        + ":$f){"
        + items
        + "{id name}}}",
        root,
        items,
    )


def find_entity(stash, kind, endpoint, box_id, name):
    """The library entity for this box record: by link first, then by name."""
    query, root, items = _entity_query(kind)
    if box_id:
        try:
            data = stash.graphql(
                query,
                {
                    "f": {
                        "stash_ids_endpoint": {
                            "endpoint": endpoint,
                            "stash_ids": [str(box_id)],
                            "modifier": "EQUALS",
                        }
                    }
                },
            )
            found = ((data or {}).get(root) or {}).get(items) or []
            if found:
                return found[0]
        except Exception:  # noqa: BLE001 - older Stash: fall back to the name
            pass
    if name:
        data = stash.graphql(
            query, {"f": {"name": {"value": str(name), "modifier": "EQUALS"}}}
        )
        found = ((data or {}).get(root) or {}).get(items) or []
        if found:
            return found[0]
    return None


def _create(stash, kind, payload):
    type_name, mutation = {
        "performer": ("PerformerCreateInput", "performerCreate"),
        "studio": ("StudioCreateInput", "studioCreate"),
        "tag": ("TagCreateInput", "tagCreate"),
    }[kind]
    data = stash.graphql(
        "mutation($input:" + type_name + "!){" + mutation + "(input:$input){id}}",
        {"input": payload},
    )
    return ((data or {}).get(mutation) or {}).get("id")


def _link_input(endpoint, box_id):
    return [
        {
            "endpoint": str(endpoint or ""),
            "stash_id": str(box_id or ""),
            "updated_at": _iso_now(),
        }
    ]


def _create_performer(stash, detail, endpoint, box_id):
    name = str(detail.get("name") or "").strip()
    if not name or not box_id:
        return None
    gender = str(detail.get("gender") or "").strip().upper()
    payload = {
        "name": name,
        "alias_list": _aliases(detail.get("aliases"), name),
        "stash_ids": _link_input(endpoint, box_id),
    }
    for key, value in (
        ("gender", gender if gender in GENDERS else None),
        ("birthdate", detail.get("birth_date")),
        ("country", detail.get("country")),
        ("ethnicity", detail.get("ethnicity")),
        ("hair_color", detail.get("hair_color")),
        ("eye_color", detail.get("eye_color")),
        ("height_cm", detail.get("height")),
        ("image", _first_url(detail.get("images"))),
    ):
        if value:
            payload[key] = value
    return _create(stash, "performer", payload)


def _create_studio(stash, detail, endpoint, box_id):
    name = str(detail.get("name") or "").strip()
    if not name or not box_id:
        return None
    payload = {
        "name": name,
        "aliases": _aliases(detail.get("aliases"), name),
        "stash_ids": _link_input(endpoint, box_id),
    }
    image = _first_url(detail.get("images"))
    urls = [
        str((item or {}).get("url") or "")
        for item in detail.get("urls") or []
        if (item or {}).get("url")
    ]
    if image:
        payload["image"] = image
    if urls:
        payload["urls"] = urls
    return _create(stash, "studio", payload)


def _create_tag(stash, detail, endpoint, box_id):
    name = str(detail.get("name") or "").strip()
    if not name or not box_id:
        return None
    payload = {
        "name": name,
        "aliases": _aliases(detail.get("aliases"), name),
        "stash_ids": _link_input(endpoint, box_id),
    }
    if detail.get("description"):
        payload["description"] = detail.get("description")
    return _create(stash, "tag", payload)


class BoxAccess:
    """Fetches full entity records from the source, only when it creates."""

    def __init__(self, stash):
        try:
            from . import sources

            self.boxes = sources.boxes_from({}, stash)
        except Exception:  # noqa: BLE001 - no box: creation is skipped
            self.boxes = {}

    def detail(self, endpoint, kind, box_id):
        if not endpoint or not box_id:
            return {}
        box = self.boxes.get(str(endpoint).strip().lower())
        if box is None:
            return {}
        try:
            from . import box as box_service

            fetcher = {
                "performer": box_service.performer_detail,
                "studio": box_service.studio_detail,
                "tag": box_service.tag_detail,
            }[kind]
            return fetcher(box, str(box_id)) or {}
        except Exception:  # noqa: BLE001 - the row keeps the name only then
            return {}


def _resolve(stash, access, kind, box_row, create_missing, endpoint):
    """One box entity as a local id, creating it when allowed."""
    box_row = box_row or {}
    box_id = str(box_row.get("id") or "").strip()
    name = str(box_row.get("name") or "").strip()
    found = find_entity(stash, kind, endpoint, box_id, name)
    if found:
        return found.get("id")
    if not create_missing:
        return None
    detail = access.detail(endpoint, kind, box_id) or {
        "name": name,
        "aliases": [],
        "images": [],
    }
    creator = {
        "performer": _create_performer,
        "studio": _create_studio,
        "tag": _create_tag,
    }[kind]
    return creator(stash, detail, endpoint, box_id)


def _cover_value(box, plugin_dir):
    """The box cover as a cached data URL, else its source URL."""
    local = str((box or {}).get("cover_local") or "").strip()
    if local and plugin_dir:
        path = os.path.join(plugin_dir, "assets", local)
        try:
            with open(path, "rb") as handle:
                data = handle.read()
            if data:
                return "data:image/jpeg;base64," + base64.b64encode(data).decode(
                    "ascii"
                )
        except OSError:
            pass
    images = (box or {}).get("images") or []
    return str((images[0] if images else "") or "").strip()


def _urls(values):
    out = []
    for item in values or []:
        url = str((item or {}).get("url") if isinstance(item, dict) else item)
        url = url.strip()
        if url and url not in out:
            out.append(url)
    return out


def scene_patch(local, box, resolved, cover, link):
    """The `sceneUpdate` input: missing fields only, plus the link and cover."""
    patch = {}
    for field, source in (
        ("title", box.get("title")),
        ("code", box.get("code")),
        ("details", box.get("details")),
    ):
        if source and not str(local.get(field) or "").strip():
            patch[field] = source
    if box.get("release_date") and not str(local.get("date") or "").strip():
        patch["date"] = box.get("release_date")
    studio = local.get("studio") or {}
    if resolved.get("studio") and not studio.get("id"):
        patch["studio_id"] = resolved["studio"]
    performers = [
        str((item or {}).get("id")) for item in local.get("performers") or []
    ]
    merged_performers = list(performers)
    for item in resolved.get("performers") or []:
        if str(item) not in merged_performers:
            merged_performers.append(str(item))
    if merged_performers and merged_performers != performers:
        patch["performer_ids"] = merged_performers
    tags = [str((item or {}).get("id")) for item in local.get("tags") or []]
    merged_tags = list(tags)
    for item in resolved.get("tags") or []:
        if str(item) not in merged_tags:
            merged_tags.append(str(item))
    if merged_tags and merged_tags != tags:
        patch["tag_ids"] = merged_tags
    local_urls = _urls(local.get("urls"))
    merged_urls = list(local_urls)
    for url in _urls(box.get("urls")):
        if url not in merged_urls:
            merged_urls.append(url)
    if merged_urls and merged_urls != local_urls:
        patch["urls"] = merged_urls
    if cover:
        patch["cover_image"] = cover
    if link is not None:
        patch["stash_ids"] = link
    return patch


def merge_links(existing, endpoint, box_id):
    """The stash-id list with this link appended; None when it is there."""
    wanted = (str(endpoint or "").lower(), str(box_id or "").lower())
    merged = []
    for item in existing or []:
        entry = (
            str(item.get("endpoint") or ""),
            str(item.get("stash_id") or ""),
        )
        if (entry[0].lower(), entry[1].lower()) == wanted:
            return None
        merged.append(
            {
                "endpoint": entry[0],
                "stash_id": entry[1],
                "updated_at": item.get("updated_at") or _iso_now(),
            }
        )
    merged.append(
        {
            "endpoint": str(endpoint or ""),
            "stash_id": str(box_id or ""),
            "updated_at": _iso_now(),
        }
    )
    return merged


def apply_metadata(conn, stash, access, scene, box, endpoint, options, plugin_dir):
    """Fills the scene's empty fields from the box row and appends the link."""
    resolved = {"performers": [], "tags": [], "studio": None}
    if options.get("metadata"):
        if box.get("studio"):
            resolved["studio"] = _resolve(
                stash,
                access,
                "studio",
                box.get("studio"),
                options.get("create_missing"),
                endpoint,
            )
        for entry in box.get("performers") or []:
            performer_id = _resolve(
                stash,
                access,
                "performer",
                entry,
                options.get("create_missing"),
                endpoint,
            )
            if performer_id:
                resolved["performers"].append(performer_id)
        for entry in box.get("tags") or []:
            tag_id = _resolve(
                stash,
                access,
                "tag",
                entry,
                options.get("create_missing"),
                endpoint,
            )
            if tag_id:
                resolved["tags"].append(tag_id)
    link = merge_links(scene.get("stash_ids"), endpoint, box.get("_id"))
    cover = _cover_value(box, plugin_dir)
    patch = scene_patch(scene, box, resolved, cover, link)
    if not patch:
        return False
    payload = {"id": str(scene.get("id"))}
    payload.update(patch)
    stash.graphql(
        "mutation($input:SceneUpdateInput!){sceneUpdate(input:$input){id}}",
        {"input": payload},
    )
    return True


# ─── Running one import ───────────────────────────────────────────────────


def _fail(conn, scene_key, reason):
    """Leaves the row as "downloaded, needs a look" with the reason."""
    downloads.update(
        conn,
        scene_key,
        {
            "status": "done",
            "error": str(reason or "failed")[:200],
            "checked_at": db.now_ms(),
        },
    )
    log.warn("import {}: {}".format(scene_key, str(reason or "failed")[:200]))
    return {"status": "error", "error": str(reason or "failed")[:200]}


def _box_row(conn, endpoint, box_id):
    result = catalog.scene(conn, {"endpoint": endpoint, "scene_id": box_id})
    row = (result or {}).get("scene") or {}
    if row:
        row["_id"] = box_id
    return row


def select_files(entries, expected):
    """(chosen entries, reason) for the folder's videos.

    One file whose duration agrees is the scene; several of them mean stop.
    A split release has no single file that long, so its parts are added up.
    """
    picked, reason = pick_main(entries, expected)
    if picked is not None:
        return [picked], ""
    if reason == "no duration":
        return [], reason
    usable = [entry for entry in entries if entry.get("duration")]
    if len(usable) > 1:
        total = sum(float(entry["duration"]) for entry in usable)
        if duration_ok(expected, total) is True:
            return usable, ""
    return [], reason


def _folder_pass(stash, folder, expected, flags):
    """The fallback: scan the folder and let Stash report the durations.

    Used when ffprobe cannot read any file (a proxy build without it, a
    corrupt file), and for split releases whose parts only add up.
    """
    job_id = _scan(stash, [folder], flags)
    _wait_scan(stash, job_id)
    scenes = scenes_under(stash, folder)
    files = []
    for scene in scenes:
        for item in scene.get("files") or []:
            files.append(
                {
                    "path": str(item.get("path") or ""),
                    "duration": item.get("duration"),
                    "size": item.get("size") or 0,
                }
            )
    chosen, reason = select_files(files, expected)
    if not chosen:
        return None, reason
    scene = scene_for(scenes, [entry["path"] for entry in chosen])
    return scene, ("" if scene is not None else "scene not found")


def run_one(conn, stash, scene_key, plugin_dir="", path_map=None, options=None):
    """Imports one row; the row's status is the only state it keeps."""
    options = options or {}
    scene_key = str(scene_key or "").strip()
    if not scene_key:
        raise ValueError("scene_key is required")
    row = downloads.get(conn, scene_key)
    if row is None:
        return {"status": "missing"}
    if row["status"] in ("downloading", "untracked"):
        return {"status": "not done"}

    stored = str(row["save_path"] or "").rstrip("/\\")
    if not stored:
        stored = os.path.dirname(str(row["content_path"] or ""))
    if not stored:
        return _fail(conn, scene_key, "no folder")
    endpoint, box_id = _split_key(scene_key)
    if not endpoint or not box_id:
        return _fail(conn, scene_key, "bad scene key")
    box = _box_row(conn, endpoint, box_id)
    expected = int(float(box.get("duration") or 0))
    if expected <= 0:
        return _fail(conn, scene_key, "no duration")

    folder = library_path(map_path(stored, path_map), stash_paths(stash))
    if not folder:
        return _fail(conn, scene_key, "not in library")

    downloads.update(
        conn,
        scene_key,
        {"status": "importing", "error": "", "checked_at": db.now_ms()},
    )
    try:
        info = system_info(stash)
        root = filesystem_path(folder, info.get("workingDir"))
        entries = videos(root, video_extensions(stash))
        if not entries:
            return _fail(conn, scene_key, "no files")
        # `path` is what this process can open; `scan` is the spelling Stash's
        # scan accepts (the configured library form).
        for entry in entries:
            relative = os.path.relpath(entry["path"], root).replace("\\", "/")
            entry["scan"] = str(folder).rstrip("/") + "/" + relative
        ffprobe = ffprobe_binary(stash, info)
        for entry in entries:
            entry["duration"] = probe_duration(ffprobe, entry["path"])

        flags = scan_flags(stash)
        chosen, reason = select_files(entries, expected)
        if not chosen and all(entry.get("duration") is None for entry in entries):
            # No probe at all: the folder itself goes through the scan and
            # Stash's own durations decide.
            scene, reason = _folder_pass(stash, folder, expected, flags)
            paths = [folder]
        elif not chosen:
            return _fail(conn, scene_key, reason)
        else:
            paths = [entry["scan"] for entry in chosen]
            job_id = _scan(stash, paths, flags)
            _wait_scan(stash, job_id)
            scene = scene_for(scenes_under(stash, paths[0]), paths)
        if scene is None:
            return _fail(conn, scene_key, reason or "scene not found")

        access = BoxAccess(stash)
        apply_metadata(
            conn, stash, access, scene, box, endpoint, options, plugin_dir
        )

        if options.get("generate"):
            flags = generate_flags(stash)
            if flags:
                payload = dict(flags)
                payload["sceneIDs"] = [str(scene.get("id"))]
                stash.graphql(
                    "mutation($input:GenerateMetadataInput!)"
                    "{metadataGenerate(input:$input)}",
                    {"input": payload},
                )

        now = db.now_ms()
        files = scene.get("files") or []
        content = str((files[0] or {}).get("path") if files else paths[0])
        downloads.update(
            conn,
            scene_key,
            {
                "status": "imported",
                "local_id": str(scene.get("id")),
                "content_path": content,
                "error": "",
                "imported_at": now,
                "checked_at": now,
            },
        )
        log.info("import {}: imported {}".format(scene_key, scene.get("id")))
        return {"status": "imported", "local_id": str(scene.get("id"))}
    except Exception as exc:  # noqa: BLE001 - the row records the failure
        return _fail(conn, scene_key, str(exc) or "failed")
