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
import json
import os
import re
import subprocess
import time

from ..core import log
from ..core.errors import PluginError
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
# Stash's Generate dialog starts with these on when nothing was ever saved
# (`getDefaultGenerateOptions` in its task settings page).
GENERATE_FALLBACK = ("covers", "sprites", "phashes", "previews", "markers")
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


# Flags the category's `defaults` type does not expose: `imagePhashes` is in
# the generate input but not in `GenerateMetadataOptions`, and asking for it
# fails the whole query. The UI map is untyped and may still hold it.
_DEFAULTS_OMIT = {"generate": ("imagePhashes",)}


def _options_node(stash, section, flags):
    """`(node, saved)`: Stash's task defaults for one section.

    Stash keeps the options the reader sees in the UI configuration
    (`ui.taskDefaults`); `defaults` is its older system-default layer and is
    only read when the UI never saved one. `saved` is False when neither
    exists, which is when Stash's own dialog defaults answer.
    """
    omitted = set(_DEFAULTS_OMIT.get(section, ()))
    query = (
        "query{configuration{ui defaults{"
        + section
        + "{"
        + " ".join(flag for flag in flags if flag not in omitted)
        + "}}}}"
    )
    try:
        data = stash.graphql(query) or {}
    except Exception:  # noqa: BLE001 - the fallbacks answer instead
        data = {}
    configuration = data.get("configuration") or {}
    ui = configuration.get("ui")
    if isinstance(ui, dict):
        task = ui.get("taskDefaults")
        node = task.get(section) if isinstance(task, dict) else None
        if isinstance(node, dict):
            return node, True
    node = (configuration.get("defaults") or {}).get(section)
    if isinstance(node, dict):
        return node, True
    return {}, False


def scan_flags(stash):
    """The reader's saved scan settings, with Stash's own UI fallback."""
    node, _saved = _options_node(stash, "scan", SCAN_FLAGS)
    return {
        flag: bool(node.get(flag, SCAN_FALLBACK.get(flag, False)))
        for flag in SCAN_FLAGS
    }


def generate_flags(stash):
    """The reader's saved generate settings; empty when nothing is selected.

    With no saved options at all, Stash's Generate dialog starts with its own
    set on, so the import does the same.
    """
    node, saved = _options_node(stash, "generate", GENERATE_FLAGS)
    if not saved:
        return {
            flag: True for flag in GENERATE_FLAGS if flag in GENERATE_FALLBACK
        }
    return {flag: True for flag in GENERATE_FLAGS if node.get(flag) is True}


def scan_path(stash, path):
    """Scan one path and return the scene it answered for, or None.

    The import runs this for the one file it chose; the Whisparr upgrade path
    uses it for the file Whisparr replaced, so both go through Stash's own
    scan settings and the same scene lookup.
    """
    target = str(path)
    job_id = _scan(stash, [target], scan_flags(stash))
    _wait_scan(stash, job_id)
    return scene_for(scenes_under(stash, target), [target])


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
    "id title code details date production_date director urls organized "
    "studio{id} performers{id} tags{id} "
    "stash_ids{endpoint stash_id updated_at} files{id path duration size}"
)


SCENES_UNDER = (
    "query($p:String!){findScenes(scene_filter:{path:{value:$p,"
    "modifier:%s}},filter:{per_page:100}){scenes{" + SCENE_FIELDS + "}}}"
)


def scenes_under(stash, path):
    """The scenes Stash has for one scanned path.

    The path criterion's INCLUDES modifier splits the value on whitespace and
    ORs the words (Stash keeps that for compatibility), so a long release path
    answers with a page of unrelated scenes and can hide the scene just
    scanned. EQUALS compares the whole file path instead; the quoted INCLUDES
    is the fallback for a path Stash stored with another spelling.
    """
    text = str(path)
    for modifier, value in (
        ("EQUALS", text),
        ("INCLUDES", '"' + text + '"'),
    ):
        try:
            data = stash.graphql(SCENES_UNDER % modifier, {"p": value}) or {}
        except Exception:  # noqa: BLE001 - try the other modifier
            continue
        scenes = (data.get("findScenes") or {}).get("scenes") or []
        if scenes:
            return scenes
    return []


def scene_for(scenes, paths):
    """The scene that owns one of `paths`."""
    wanted = {_norm_path(path) for path in paths}
    for scene in scenes or []:
        for item in scene.get("files") or []:
            if _norm_path(item.get("path")) in wanted:
                return scene
    return None


def _first_url(images):
    for item in images or []:
        url = str((item or {}).get("url") or "").strip()
        if url:
            return url
    return ""


def _aliases(values, name):
    """The source's aliases, without the name itself or case-insensitive repeats.

    Stash's performer validation rejects a duplicate alias, while tag and
    studio validation do not; sending the same alias twice is never meaningful
    for any of the three.
    """
    seen = {str(name or "").strip().lower()}
    clean = []
    for value in values or []:
        text = str(value or "").strip()
        key = text.lower()
        if text and key not in seen:
            seen.add(key)
            clean.append(text)
    return clean


def _measurements(detail):
    """The source's four numbers as Stash's one string (`86D-58-85`)."""
    band = ""
    if detail.get("band_size"):
        band = "{}{}".format(detail["band_size"], detail.get("cup_size") or "")
    waist = str(detail["waist_size"]) if detail.get("waist_size") else ""
    hip = str(detail["hip_size"]) if detail.get("hip_size") else ""
    return "-".join([band, waist, hip]).strip("-") or None


def _body_mods(values):
    """A source's `{location, description}` list as Stash's text field."""
    lines = []
    for item in values or []:
        location = str((item or {}).get("location") or "").strip()
        description = str((item or {}).get("description") or "").strip()
        if location and description:
            lines.append("{}: {}".format(location, description))
        elif location or description:
            lines.append(description or location)
    return "\n".join(lines) or None


def _year(value):
    """A source's career year as the date string Stash's field takes."""
    try:
        year = int(value)
    except (TypeError, ValueError):
        return None
    return str(year) if year else None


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


def _entity_query(kind, per_page=1):
    type_name, field, root, items = ENTITY_SPEC[kind]
    return (
        "query($f:"
        + type_name
        + "){"
        + root
        + "(filter:{per_page:"
        + str(int(per_page))
        + "},"
        + field
        + ":$f){"
        + items
        + "{id name stash_ids{endpoint stash_id}}}}",
        root,
        items,
    )


def _query_entities(stash, kind, criteria):
    """Rows matching one filter; two at most, which is all ambiguity needs."""
    query, root, items = _entity_query(kind, 2)
    data = stash.graphql(query, {"f": criteria}) or {}
    return ((data.get(root) or {}).get(items)) or []


def _find_by_alias(stash, kind, name):
    return _query_entities(
        stash,
        kind,
        {"aliases": {"value": str(name), "modifier": "EQUALS"}},
    )


def _warning(kind, name, reason, other=""):
    return {
        "kind": kind,
        "name": str(name or ""),
        "reason": reason,
        "other": str(other or ""),
    }


def find_entity(stash, kind, endpoint, box_id, name):
    """The library entity for this box record, and a refused-match reason.

    The order is Stash's own (`pkg/match/scraped.go`): link, then name, then
    an exact alias. A step that matches more than one local record is
    ambiguous and stops there: attaching metadata to one of several records
    would be a guess, so the caller skips it with a warning. The comparison is
    Stash's own SQL, so no folding happens here.

    Returns `(entity, reason, other)`: `reason` is empty when an entity was
    found or when nothing matched; for an ambiguous match `other` is how many
    local records answered.
    """
    if box_id:
        query, root, items = _entity_query(kind, 2)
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
                return found[0], "", ""
        except Exception:  # noqa: BLE001 - older Stash: fall back to the name
            pass
    if not name:
        return None, "", ""
    found = _query_entities(
        stash,
        kind,
        {"name": {"value": str(name), "modifier": "EQUALS"}},
    )
    if len(found) > 1:
        return None, "ambiguous_name", str(len(found))
    if found:
        return found[0], "", ""
    found = _find_by_alias(stash, kind, name)
    if len(found) > 1:
        return None, "ambiguous_alias", str(len(found))
    if found:
        return found[0], "", ""
    return None, "", ""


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


_ALIAS_OWNER = re.compile(r"is used as alias for '([^']*)'")
_DUPLICATE_ALIAS = re.compile(r"contains duplicate alias '([^']*)'")


def _collision(error):
    """(reason, other) when a create failed over a name or alias collision."""
    text = str(error or "")
    if "is used as alias for" in text:
        found = _ALIAS_OWNER.search(text)
        return "alias_collision", found.group(1) if found else ""
    if "contains duplicate alias" in text:
        found = _DUPLICATE_ALIAS.search(text)
        return "duplicate_alias", found.group(1) if found else ""
    if "already exists" in text and "with name" in text:
        return "name_exists", ""
    return "", ""


def _create_guarded(stash, kind, name, payload, warnings):
    """Create, or record a name/alias collision and skip just this entity.

    A collision is deterministic, so a retry would fail the same way; anything
    else (network, invalid payload) still fails the row as before.
    """
    try:
        return _create(stash, kind, payload)
    except Exception as exc:  # noqa: BLE001 - only collisions are skipped
        reason, other = _collision(exc)
        if not reason:
            raise
        warnings.append(_warning(kind, name, reason, other))
        return None


def _create_performer(stash, detail, endpoint, box_id, warnings=None):
    warnings = warnings if warnings is not None else []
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
        ("measurements", _measurements(detail)),
        ("fake_tits", detail.get("breast_type")),
        ("career_start", _year(detail.get("career_start_year"))),
        ("career_end", _year(detail.get("career_end_year"))),
        ("tattoos", _body_mods(detail.get("tattoos"))),
        ("piercings", _body_mods(detail.get("piercings"))),
    ):
        if value:
            payload[key] = value
    return _create_guarded(stash, "performer", name, payload, warnings)


def _parent_studio(stash, access, parent, endpoint, depth, warnings=None):
    """The parent studio's local id, created first when it is missing.

    Stash's own identify creates the parent alongside the studio, so a scene
    never ends up under a studio whose parent was silently dropped. Its
    stash-box fragment carries the immediate parent only, so one level up is
    what it can create; the same limit here also stops a cycle from
    recursing. (The schema is recursive and a deeper chain would simply be
    flattened to its immediate parent, as in Stash.)
    """
    warnings = warnings if warnings is not None else []
    parent = parent or {}
    parent_id = str(parent.get("id") or "").strip()
    parent_name = str(parent.get("name") or "").strip()
    if not parent_id and not parent_name:
        return None
    found, reason, other = find_entity(
        stash, "studio", endpoint, parent_id, parent_name
    )
    if reason:
        warnings.append(_warning("studio", parent_name, reason, other))
        return None
    if found:
        return found.get("id")
    if depth >= 1 or not parent_id:
        return None
    detail = access.detail(endpoint, "studio", parent_id) or {}
    if not detail.get("name"):
        detail = {"name": parent_name, "aliases": [], "images": []}
    return _create_studio(
        stash,
        access,
        detail,
        endpoint,
        parent_id,
        depth + 1,
        warnings,
    )


def _create_studio(
    stash, access, detail, endpoint, box_id, depth=0, warnings=None
):
    warnings = warnings if warnings is not None else []
    name = str(detail.get("name") or "").strip()
    if not name or not box_id:
        return None
    payload = {
        "name": name,
        "aliases": _aliases(detail.get("aliases"), name),
        "stash_ids": _link_input(endpoint, box_id),
    }
    parent_id = _parent_studio(
        stash,
        access,
        detail.get("parent"),
        endpoint,
        depth,
        warnings,
    )
    if parent_id:
        payload["parent_id"] = parent_id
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
    if detail.get("details"):
        payload["details"] = detail.get("details")
    return _create_guarded(stash, "studio", name, payload, warnings)


def _create_tag(stash, detail, endpoint, box_id, warnings=None):
    warnings = warnings if warnings is not None else []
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
    image = _first_url(detail.get("images"))
    if image:
        payload["image"] = image
    return _create_guarded(stash, "tag", name, payload, warnings)


class BoxAccess:
    """Fetches full entity records from the source, only when it creates."""

    def __init__(self, stash, conn=None):
        # An unreadable source list is not "no box for this entity": keeping
        # the difference lets `detail` fail the row instead of letting it
        # create an entity from the name alone.
        self.conn = conn
        self.error = ""
        try:
            from . import sources

            self.boxes = sources.boxes_from({}, stash)
        except Exception as exc:  # noqa: BLE001 - recorded, raised on use
            self.boxes = {}
            self.error = str(exc)[:200] or exc.__class__.__name__

    def detail(self, endpoint, kind, box_id):
        if not endpoint or not box_id:
            return {}
        if self.error:
            raise RuntimeError(
                "source access failed: " + self.error
            )
        box = self.boxes.get(str(endpoint).strip().lower())
        if box is None:
            # A source removed or respelled after the push. Failing the row
            # keeps a retry possible; a name-only entity cannot be repaired.
            raise RuntimeError(
                "source is not configured: " + str(endpoint)
            )
        from . import box as box_service
        from . import capabilities

        if self.conn is not None:
            cap = capabilities.ensure(self.conn, endpoint, box)
            if not cap or cap["status"] != capabilities.SUPPORTED:
                raise RuntimeError(
                    "source is unavailable: {}".format(
                        capabilities.unavailable_detail(cap)
                    )
                )

        fetcher = {
            "performer": box_service.performer_detail,
            "studio": box_service.studio_detail,
            "tag": box_service.tag_detail,
        }[kind]
        # A source failure is the row's to report and retry: falling back to
        # the name-only payload here would create an incomplete entity.
        return fetcher(box, str(box_id)) or {}


def _resolve(
    stash,
    access,
    kind,
    box_row,
    create_missing,
    endpoint,
    warnings,
):
    """One box entity as a local id, creating it when allowed.

    A refused match (more than one candidate) and a creation collision are
    both recorded in `warnings` and leave the entity out; the scene still
    receives everything else.
    """
    box_row = box_row or {}
    box_id = str(box_row.get("id") or "").strip()
    name = str(box_row.get("name") or "").strip()
    found, reason, other = find_entity(stash, kind, endpoint, box_id, name)
    if reason:
        warnings.append(_warning(kind, name, reason, other))
        return None
    if found:
        return found.get("id")
    if not create_missing:
        return None
    detail = access.detail(endpoint, kind, box_id) or {
        "name": name,
        "aliases": [],
        "images": [],
    }
    if kind == "studio":
        # A studio carries a parent, which may need creating first.
        return _create_studio(
            stash,
            access,
            detail,
            endpoint,
            box_id,
            0,
            warnings,
        )
    creator = {
        "performer": _create_performer,
        "tag": _create_tag,
    }[kind]
    return creator(stash, detail, endpoint, box_id, warnings)


_UPDATE = {
    "performer": ("PerformerUpdateInput", "performerUpdate"),
    "studio": ("StudioUpdateInput", "studioUpdate"),
    "tag": ("TagUpdateInput", "tagUpdate"),
}


def _add_link(stash, kind, found, endpoint, box_id):
    """Give a name/alias match this source link; True when it was added.

    The quick import's page looks the entity up by its stash-box id after the
    press, so a match found by name alone must carry the link or the page
    still reads it as source-only.
    """
    merged = merge_links(found.get("stash_ids"), endpoint, box_id)
    if merged is None:
        return False
    type_name, mutation = _UPDATE[kind]
    stash.graphql(
        "mutation($input:" + type_name + "!){" + mutation + "(input:$input){id}}",
        {"input": {"id": str(found.get("id")), "stash_ids": merged}},
    )
    return True


def import_entity(conn, payload, plugin_dir=None, stash=None):
    """One source entity as a local record: linked, or created.

    The quick-import op. It follows the download importer's rules — link, then
    exact name, then exact alias; an ambiguous match is refused; creation uses
    the source's own fields and a studio's parent is created first — and adds
    what only the page needs: a name or alias match is linked to the source,
    so the page that sent it becomes local.
    """
    kind = str(payload.get("kind") or "").strip().lower()
    endpoint = str(payload.get("endpoint") or "").strip()
    box_id = str(payload.get("stash_id") or "").strip()
    name = str(payload.get("name") or "").strip()
    if kind not in ENTITY_SPEC:
        raise ValueError("unknown entity kind: {}".format(kind))
    if not endpoint or not box_id:
        raise ValueError("endpoint and stash id are required")
    if stash is None:
        raise RuntimeError("stash is unavailable")

    warnings = []
    found, reason, other = find_entity(stash, kind, endpoint, box_id, name)
    if reason:
        warnings.append(_warning(kind, name, reason, other))
        return {
            "id": None,
            "created": False,
            "linked": False,
            "warnings": warnings,
        }
    if found:
        linked = _add_link(stash, kind, found, endpoint, box_id)
        return {
            "id": str(found.get("id") or "") or None,
            "created": False,
            "linked": linked,
            "warnings": warnings,
        }

    access = BoxAccess(stash, conn)
    detail = access.detail(endpoint, kind, box_id) or {
        "name": name,
        "aliases": [],
        "images": [],
    }
    if kind == "studio":
        entity_id = _create_studio(
            stash, access, detail, endpoint, box_id, 0, warnings
        )
    elif kind == "performer":
        entity_id = _create_performer(
            stash, detail, endpoint, box_id, warnings
        )
    else:
        entity_id = _create_tag(stash, detail, endpoint, box_id, warnings)
    if not entity_id and not warnings:
        warnings.append(_warning(kind, name, "create_failed"))
    return {
        "id": str(entity_id) if entity_id else None,
        "created": bool(entity_id),
        "linked": False,
        "warnings": warnings,
    }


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


IDENTIFY_OPTIONS_QUERY = (
    "query{configuration{defaults{identify{"
    "options{performerGenders setCoverImage setOrganized "
    "fieldOptions{field strategy createMissing}}"
    "sources{source{stash_box_endpoint} "
    "options{performerGenders setCoverImage setOrganized "
    "fieldOptions{field strategy createMissing}}}}}}}"
)
IMPORT_FIELDS = (
    "title",
    "code",
    "date",
    "production_date",
    "director",
    "details",
    "url",
    "studio",
    "performers",
    "tags",
)


def _endpoint_key(value):
    return str(value or "").strip().lower().rstrip("/")


def identify_options(stash, endpoint):
    """The Identify options that apply to this stash-box source.

    Stash resolves a source's own options first, then its saved defaults,
    then MERGE with no creation; the cover switch defaults to on and the
    organized flag to off (internal/identify). The import follows the same
    order, so the options dialog and an import cannot disagree.
    """
    try:
        data = stash.graphql(IDENTIFY_OPTIONS_QUERY) or {}
    except Exception:  # noqa: BLE001 - the defaults answer instead
        data = {}
    identify = (
        ((data.get("configuration") or {}).get("defaults") or {}).get(
            "identify"
        )
    ) or {}

    # The source's own layer first; it overrides the saved defaults.
    layers = []
    wanted = _endpoint_key(endpoint)
    for entry in identify.get("sources") or []:
        source = (entry or {}).get("source") or {}
        if wanted and _endpoint_key(source.get("stash_box_endpoint")) == wanted:
            layers.append((entry or {}).get("options") or {})
            break
    layers.append(identify.get("options") or {})

    def first(key):
        for layer in layers:
            value = layer.get(key)
            if value is not None:
                return value
        return None

    def field_option(name):
        for layer in layers:
            for entry in layer.get("fieldOptions") or []:
                if (entry or {}).get("field") == name:
                    return entry or {}
        return {}

    fields = {}
    for name in IMPORT_FIELDS:
        entry = field_option(name)
        strategy = str(entry.get("strategy") or "MERGE").upper()
        # Stash's getFieldStrategy() treats an invalid strategy as MERGE; an
        # unknown string must not act like OVERWRITE here.
        if strategy not in ("MERGE", "OVERWRITE", "IGNORE"):
            strategy = "MERGE"
        fields[name] = {
            "strategy": strategy,
            "create_missing": entry.get("createMissing") is True,
        }

    genders = None
    for layer in layers:
        if layer.get("performerGenders"):
            genders = [
                str(gender).upper() for gender in layer["performerGenders"]
            ]
            break

    return {
        "fields": fields,
        "performer_genders": genders,
        "set_cover": first("setCoverImage") is not False,
        "set_organized": first("setOrganized") is True,
    }


def _strategy(options, field):
    entry = (options.get("fields") or {}).get(field) or {}
    return entry.get("strategy") or "MERGE"


def _creates(options, field):
    entry = (options.get("fields") or {}).get(field) or {}
    return bool(entry.get("create_missing"))


def _merged_ids(existing, incoming, strategy):
    """The id list a multi-value field gets, or None for "leave it alone"."""
    if strategy == "IGNORE" or not incoming:
        return None
    if strategy == "OVERWRITE":
        return list(incoming)
    merged = list(existing)
    for item in incoming:
        if item not in merged:
            merged.append(item)
    return merged


def scene_patch(local, box, resolved, cover, link, options=None):
    """The `sceneUpdate` input, following the Identify field strategies.

    MERGE fills a single-value field only when it is empty and unions a
    list; OVERWRITE replaces either one; IGNORE leaves the field alone. The
    stash-box link is always appended, and the cover and organized flag
    follow the switches in the same options.
    """
    options = options or {}
    patch = {}

    def single(field, box_value, local_value):
        if not box_value or _strategy(options, field) == "IGNORE":
            return
        current = str(local_value or "").strip()
        strategy = _strategy(options, field)
        if strategy == "MERGE" and current:
            return
        if str(box_value) != current:
            patch[field] = box_value

    single("title", box.get("title"), local.get("title"))
    single("code", box.get("code"), local.get("code"))
    single("details", box.get("details"), local.get("details"))
    single("date", box.get("release_date"), local.get("date"))
    single(
        "production_date",
        box.get("production_date"),
        local.get("production_date"),
    )
    single("director", box.get("director"), local.get("director"))

    studio = local.get("studio") or {}
    strategy = _strategy(options, "studio")
    if resolved.get("studio") and strategy != "IGNORE":
        current = str(studio.get("id") or "")
        if (strategy == "OVERWRITE" or not current) and str(
            resolved["studio"]
        ) != current:
            patch["studio_id"] = resolved["studio"]

    performers = [
        str((item or {}).get("id")) for item in local.get("performers") or []
    ]
    merged = _merged_ids(
        performers,
        [str(item) for item in resolved.get("performers") or []],
        _strategy(options, "performers"),
    )
    if merged is not None and merged != performers:
        patch["performer_ids"] = merged

    tags = [str((item or {}).get("id")) for item in local.get("tags") or []]
    merged = _merged_ids(
        tags,
        [str(item) for item in resolved.get("tags") or []],
        _strategy(options, "tags"),
    )
    if merged is not None and merged != tags:
        patch["tag_ids"] = merged

    local_urls = _urls(local.get("urls"))
    merged = _merged_ids(
        local_urls,
        _urls(box.get("urls")),
        _strategy(options, "url"),
    )
    if merged is not None and merged != local_urls:
        patch["urls"] = merged

    if cover and options.get("set_cover", True):
        patch["cover_image"] = cover
    if link is not None:
        patch["stash_ids"] = link
    if options.get("set_organized") and not local.get("organized"):
        patch["organized"] = True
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
    """Applies the box row to the scene, following the Identify options.

    Without the metadata switch the scan is the whole import: the scene is
    left exactly as Stash scanned it, with no fields, no entities and not
    even the stash-box link.

    Returns the entities the match refused to attach — ambiguous names or
    aliases, and creation collisions — so the row can say what was left out.
    """
    options = options or {}
    warnings = []
    if not options.get("metadata"):
        return warnings
    resolved = {"performers": [], "tags": [], "studio": None}
    if box.get("studio") and _strategy(options, "studio") != "IGNORE":
        resolved["studio"] = _resolve(
            stash,
            access,
            "studio",
            box.get("studio"),
            _creates(options, "studio"),
            endpoint,
            warnings,
        )
    # A scraped performer without a gender is kept, as in Stash.
    genders = options.get("performer_genders")
    if _strategy(options, "performers") != "IGNORE":
        for entry in box.get("performers") or []:
            gender = str((entry or {}).get("gender") or "").upper()
            if genders and gender and gender not in genders:
                continue
            performer_id = _resolve(
                stash,
                access,
                "performer",
                entry,
                _creates(options, "performers"),
                endpoint,
                warnings,
            )
            if performer_id:
                resolved["performers"].append(performer_id)
    if _strategy(options, "tags") != "IGNORE":
        for entry in box.get("tags") or []:
            tag_id = _resolve(
                stash,
                access,
                "tag",
                entry,
                _creates(options, "tags"),
                endpoint,
                warnings,
            )
            if tag_id:
                resolved["tags"].append(tag_id)
    link = merge_links(scene.get("stash_ids"), endpoint, box.get("_id"))
    cover = _cover_value(box, plugin_dir)
    patch = scene_patch(scene, box, resolved, cover, link, options)
    if not patch:
        return warnings
    payload = {"id": str(scene.get("id"))}
    payload.update(patch)
    stash.graphql(
        "mutation($input:SceneUpdateInput!){sceneUpdate(input:$input){id}}",
        {"input": payload},
    )
    return warnings


def _fail(conn, scene_key, reason):
    """Leaves the row as "downloaded, needs a look" with the reason."""
    downloads.update(
        conn,
        scene_key,
        {
            "status": "done",
            "error": str(reason or "failed")[:200],
            "warnings": "[]",
            "checked_at": db.now_ms(),
            "import_file": "",
            "scan_job_id": "",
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

    One file whose duration agrees is the scene. A split release has no single
    file that long, so it is not imported automatically: the reader matches it
    by hand in the downloads view. Nothing else in the folder is ever scanned.
    """
    picked, reason = pick_main(entries, expected)
    if picked is not None:
        return [picked], ""
    return [], reason


_ACTION_MISSING = ("group missing", "tag missing")


def _row_actions(row):
    """The policy's import actions as recorded at push time.

    `group_id` is a JSON array; a row pushed before the list change holds one
    id as plain text, which is read as a one-item list.
    """
    raw_group = str((row or {}).get("group_id") or "").strip()
    try:
        groups = json.loads(raw_group) if raw_group else []
    except ValueError:
        groups = [raw_group]
    if not isinstance(groups, list):
        groups = [groups]
    group_ids = list(
        dict.fromkeys(
            str(item).strip()
            for item in groups
            if isinstance(item, (str, int)) and str(item).strip()
        )
    )
    try:
        raw = json.loads((row or {}).get("tag_ids") or "[]")
    except ValueError:
        raw = []
    tag_ids = [str(item).strip() for item in raw if str(item).strip()]
    return group_ids, tag_ids


def _scene_links(stash, scene_id):
    """The scene's group memberships and tags, for a merge rather than a wipe.

    A membership is `(group id, scene_index)`: the update sends the whole
    `groups` list, and an index left out is written as NULL, which reorders
    a multi-part group.
    """
    data = stash.graphql(
        "query($id:ID!){findScene(id:$id){"
        "groups{group{id} scene_index} tags{id}}}",
        {"id": str(scene_id)},
    ) or {}
    scene = data.get("findScene") or {}
    groups = [
        (
            str(((entry or {}).get("group") or {}).get("id") or ""),
            (entry or {}).get("scene_index"),
        )
        for entry in scene.get("groups") or []
    ]
    tags = [
        str((entry or {}).get("id") or "")
        for entry in scene.get("tags") or []
    ]
    return [item for item in groups if item[0]], [
        item for item in tags if item
    ]


def _apply_policy_actions(stash, scene, row):
    """Adds the policy's group and tags after the metadata patch.

    A group or tag deleted since the push fails the first import so the reader
    sees it; a retry (the row's error names the missing kind) skips the missing
    entries with a warning instead of blocking the scene forever.
    """
    group_ids, tag_ids = _row_actions(row)
    if not group_ids and not tag_ids:
        return True, ""
    relax = str(row.get("error") or "") in _ACTION_MISSING
    scene_id = str(scene.get("id") or "")
    if not scene_id:
        return False, "no scene"
    if group_ids:
        data = stash.graphql(
            "query($ids:[ID!]!){findGroups(ids:$ids){groups{id}}}",
            {"ids": group_ids},
        ) or {}
        found = {
            str((entry or {}).get("id") or "")
            for entry in (data.get("findGroups") or {}).get("groups") or []
        }
        missing = [group for group in group_ids if group not in found]
        if missing and not relax:
            return False, "group missing"
        if missing:
            log.warn(
                "import: {} group(s) are gone; skipping them".format(
                    len(missing)
                )
            )
            group_ids = [group for group in group_ids if group in found]
    if tag_ids:
        data = stash.graphql(
            "query($ids:[ID!]!){findTags(ids:$ids){tags{id}}}",
            {"ids": tag_ids},
        ) or {}
        found = {
            str((entry or {}).get("id") or "")
            for entry in (data.get("findTags") or {}).get("tags") or []
        }
        missing = [tag for tag in tag_ids if tag not in found]
        if missing and not relax:
            return False, "tag missing"
        if missing:
            log.warn(
                "import: {} tag(s) are gone; skipping them".format(
                    len(missing)
                )
            )
            tag_ids = [tag for tag in tag_ids if tag in found]
    current_groups, current_tags = _scene_links(stash, scene_id)
    payload = {"id": scene_id}
    if tag_ids:
        merged = current_tags + [
            tag for tag in tag_ids if tag not in current_tags
        ]
        if merged != current_tags:
            payload["tag_ids"] = merged
    member = {item[0] for item in current_groups}
    additions = [group for group in group_ids if group not in member]
    if additions:
        payload["groups"] = [
            {"group_id": existing, "scene_index": index}
            for existing, index in current_groups
        ] + [{"group_id": group} for group in additions]
    if len(payload) == 1:
        return True, ""
    stash.graphql(
        "mutation($input:SceneUpdateInput!){sceneUpdate(input:$input){id}}",
        {"input": payload},
    )
    return True, ""


def run_one(
    conn,
    stash,
    scene_key,
    plugin_dir="",
    path_map=None,
    options=None,
    file="",
):
    """Imports one row; the row's status is the only state it keeps.

    `file` is the reader's manual choice from the picker, relative to the
    row's folder. It bypasses the duration match: the reader already decided
    which file is the scene, so only that file is scanned.
    """
    options = options or {}
    scene_key = str(scene_key or "").strip()
    if not scene_key:
        raise ValueError("scene_key is required")
    row = downloads.get(conn, scene_key)
    if row is None:
        return {"status": "missing"}
    if row["status"] in ("downloading", "untracked"):
        return {"status": "not done"}
    # The picker queues the import by writing `import_file`; the daemon only
    # names the row, so the file choice is read back here.
    file = str(file or row.get("import_file") or "").strip()

    # The qB path comes from its category, so the content path the poll read
    # is the exact file or folder; a folder-prefix mapping from before that
    # still works when the policy carries none.
    stored = str(row["content_path"] or "").rstrip("/\\")
    if not stored:
        stored = str(row["save_path"] or "").rstrip("/\\")
    if not stored:
        return _fail(conn, scene_key, "no folder")
    row_from = str(row.get("path_from") or "")
    row_to = str(row.get("path_to") or "")
    mapping = (row_from, row_to) if (row_from or row_to) else path_map
    endpoint, box_id = _split_key(scene_key)
    if not endpoint or not box_id:
        return _fail(conn, scene_key, "bad scene key")
    box = _box_row(conn, endpoint, box_id)
    expected = int(float(box.get("duration") or 0))

    target = library_path(map_path(stored, mapping), stash_paths(stash))
    if not target:
        return _fail(conn, scene_key, "not in library")

    downloads.update(
        conn,
        scene_key,
        {
            "status": "importing",
            "error": "",
            "warnings": "[]",
            "checked_at": db.now_ms(),
        },
    )
    try:
        info = system_info(stash)
        local = filesystem_path(target, info.get("workingDir"))
        manual = str(file or "").strip()
        if manual:
            # The reader named the file, so the box's duration is not needed:
            # a scene without one still gets its single chosen file scanned.
            if os.path.isdir(local):
                relative = manual.replace("\\", "/").lstrip("/")
                local_file = os.path.join(local, *relative.split("/"))
                scan = str(target).rstrip("/") + "/" + relative
            else:
                # The row's content path is a file already; the choice is it.
                local_file = local
                scan = target
            if not os.path.isfile(local_file):
                return _fail(conn, scene_key, "missing")
            entries = [
                {
                    "path": local_file,
                    "size": os.path.getsize(local_file),
                    "scan": scan,
                }
            ]
            chosen, reason = entries, ""
            flags = scan_flags(stash)
        else:
            if os.path.isfile(local):
                # A single-file torrent under a category can land directly in
                # the category folder; scanning that folder would sweep in
                # other torrents' files, so only this file is looked at.
                entries = [
                    {
                        "path": local,
                        "size": os.path.getsize(local),
                        "scan": target,
                    }
                ]
            else:
                if not os.path.isdir(local):
                    return _fail(conn, scene_key, "missing")
                entries = videos(local, video_extensions(stash))
                if not entries:
                    return _fail(conn, scene_key, "no files")
                # `path` is what this process can open; `scan` is the spelling
                # Stash's scan accepts (the configured library form).
                for entry in entries:
                    relative = os.path.relpath(entry["path"], local).replace(
                        "\\", "/"
                    )
                    entry["scan"] = str(target).rstrip("/") + "/" + relative
            ffprobe = ffprobe_binary(stash, info)
            for entry in entries:
                entry["duration"] = probe_duration(ffprobe, entry["path"])

            flags = scan_flags(stash)
            chosen, reason = select_files(entries, expected)
            if not chosen and all(
                entry.get("duration") is None for entry in entries
            ):
                # Nothing could be probed, so nothing can be verified.
                # Scanning the folder to find out would put every file in the
                # library before the match is known; the reader matches the
                # file by hand instead.
                return _fail(conn, scene_key, "durations unreadable")
            if not chosen:
                return _fail(conn, scene_key, reason)
        paths = [entry["scan"] for entry in chosen]
        job_id = _scan(stash, paths, flags)
        downloads.update(conn, scene_key, {"scan_job_id": str(job_id)})
        _wait_scan(stash, job_id)
        scene = scene_for(scenes_under(stash, paths[0]), paths)
        if scene is None:
            return _fail(conn, scene_key, reason or "scene not found")

        access = BoxAccess(stash, conn)
        options = dict(options)
        options.update(identify_options(stash, endpoint))
        warnings = apply_metadata(
            conn, stash, access, scene, box, endpoint, options, plugin_dir
        )
        # The policy's own actions follow the metadata switch: with it off the
        # reader asked for a bare scan, and the grouping waits for the next
        # import attempt.
        if options.get("metadata"):
            ok, reason = _apply_policy_actions(stash, scene, row)
            if not ok:
                return _fail(conn, scene_key, reason)

        generated = False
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
                generated = True

        now = db.now_ms()
        files = scene.get("files") or []
        content = str((files[0] or {}).get("path") if files else paths[0])
        values = {
            "status": "imported",
            "local_id": str(scene.get("id")),
            "content_path": content,
            "error": "",
            "warnings": json.dumps(warnings, ensure_ascii=False),
            "imported_at": now,
            "checked_at": now,
            "import_file": "",
            "scan_job_id": "",
        }
        if options.get("metadata"):
            values["metadata_at"] = now
        if generated:
            values["generate_at"] = now
        downloads.update(conn, scene_key, values)
        log.info("import {}: imported {}".format(scene_key, scene.get("id")))
        return {"status": "imported", "local_id": str(scene.get("id"))}
    except Exception as exc:  # noqa: BLE001 - the row records the failure
        return _fail(conn, scene_key, str(exc) or "failed")


def scene_by_id(stash, scene_id):
    """One scene by its library id, or None."""
    data = stash.graphql(
        "query($id:ID!){findScene(id:$id){" + SCENE_FIELDS + "}}",
        {"id": str(scene_id or "")},
    )
    return (data or {}).get("findScene")


def _row_folder(conn, stash, row):
    """(target, local, reason): the row's folder in both spellings."""
    stored = str(row.get("content_path") or "").rstrip("/\\")
    if not stored:
        stored = str(row.get("save_path") or "").rstrip("/\\")
    if not stored:
        return "", "", "no folder"
    row_from = str(row.get("path_from") or "")
    row_to = str(row.get("path_to") or "")
    mapping = (row_from, row_to) if (row_from or row_to) else ("", "")
    target = library_path(map_path(stored, mapping), stash_paths(stash))
    if not target:
        return "", "", "not in library"
    info = system_info(stash)
    local = filesystem_path(target, info.get("workingDir"))
    if not os.path.exists(local):
        return "", "", "missing"
    return target, local, ""


def _pickable(row):
    """The reason a row cannot pick a file, or "" when it can."""
    if row is None:
        return "missing"
    if not int(row.get("import_enabled", 1) or 0):
        return "download only"
    if row.get("status") in ("downloading", "untracked", "importing"):
        return "not done"
    return ""


def _video_entries(stash, local):
    """(relative path, size) for the videos under the row's folder."""
    if os.path.isfile(local):
        return [{"path": os.path.basename(local), "size": os.path.getsize(local)}]
    entries = []
    for item in videos(local, video_extensions(stash)):
        relative = os.path.relpath(item["path"], local).replace("\\", "/")
        entries.append({"path": relative, "size": item["size"]})
    return entries


def candidates(conn, stash, scene_key):
    """The row's videos for the manual picker, with best-effort durations."""
    row = downloads.get(conn, scene_key)
    reason = _pickable(row)
    if reason:
        return {"error": reason}
    _target, local, reason = _row_folder(conn, stash, row)
    if reason:
        return {"error": reason}
    entries = _video_entries(stash, local)
    if not entries:
        return {"error": "no files"}
    entries.sort(key=lambda item: item["size"], reverse=True)
    entries = entries[:50]
    info = system_info(stash)
    ffprobe = ffprobe_binary(stash, info)
    for entry in entries:
        entry["duration"] = probe_duration(
            ffprobe, os.path.join(local, *entry["path"].split("/"))
        )
    return {"files": entries}


# Why a row's folder cannot take a manual pick, as the code the dialog words.
_FOLDER_ERRORS = {
    "no folder": "downloads.noFolder",
    "not in library": "downloads.notInLibrary",
    "missing": "downloads.folderMissing",
}


def choose_file(conn, stash, scene_key, relative):
    """Records the reader's manual file and queues the import for it.

    The path is checked against the row's own folder, not trusted: a crafted
    value must not make the importer scan a file elsewhere on the disk.
    """
    row = downloads.get(conn, scene_key)
    if row is None:
        raise PluginError("downloads.actionMissing")
    if not int(row.get("import_enabled", 1) or 0):
        raise PluginError("downloads.importDisabled")
    if row.get("status") in ("downloading", "untracked", "importing"):
        raise PluginError("downloads.notDone")
    _target, local, reason = _row_folder(conn, stash, row)
    if reason:
        raise PluginError(_FOLDER_ERRORS[reason])
    relative = str(relative or "").replace("\\", "/").strip().lstrip("/")
    if not relative:
        raise PluginError("downloads.fileRequired")
    base = local if os.path.isdir(local) else os.path.dirname(local)
    base = os.path.realpath(base)
    full = os.path.realpath(os.path.join(base, *relative.split("/")))
    if os.path.commonpath([base, full]) != base:
        raise PluginError("downloads.fileOutside")
    if not os.path.isfile(full):
        raise PluginError("downloads.fileMissing")
    extension = relative.rsplit(".", 1)[-1].lower() if "." in relative else ""
    if extension not in video_extensions(stash):
        raise PluginError("downloads.fileNotVideo")
    downloads.update(
        conn,
        scene_key,
        {
            "import_file": relative,
            "status": "importing",
            "error": "",
            "checked_at": db.now_ms(),
        },
    )
    return downloads.get(conn, scene_key)


def refresh(conn, stash, scene_key, metadata=False, generate=False, plugin_dir=""):
    """Runs the catch-up import steps on a row that is already imported."""
    row = downloads.get(conn, scene_key)
    if row is None:
        raise PluginError("downloads.actionMissing")
    scene_id = str(row.get("local_id") or "")
    if row.get("status") != "imported" or not scene_id:
        raise PluginError("downloads.notImported")
    values = {}
    if metadata:
        endpoint, box_id = _split_key(scene_key)
        box = _box_row(conn, endpoint, box_id)
        if not box:
            raise RuntimeError("box row is gone")
        scene = scene_by_id(stash, scene_id)
        if not scene:
            raise RuntimeError("scene is gone")
        options = {"metadata": True}
        options.update(identify_options(stash, endpoint))
        warnings = apply_metadata(
            conn, stash, BoxAccess(stash, conn), scene, box, endpoint,
            options, plugin_dir,
        )
        ok, reason = _apply_policy_actions(stash, scene, row)
        if not ok:
            raise RuntimeError(reason)
        values["warnings"] = json.dumps(warnings, ensure_ascii=False)
        values["metadata_at"] = db.now_ms()
    if generate:
        flags = generate_flags(stash)
        if not flags:
            raise PluginError("downloads.noGenerateFlags")
        payload = dict(flags)
        payload["sceneIDs"] = [scene_id]
        stash.graphql(
            "mutation($input:GenerateMetadataInput!)"
            "{metadataGenerate(input:$input)}",
            {"input": payload},
        )
        values["generate_at"] = db.now_ms()
    if values:
        downloads.update(conn, scene_key, values)
    return downloads.get(conn, scene_key)
