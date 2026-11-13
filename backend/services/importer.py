"""Import one completed download: scan its folder, pick the scene, link it.

The heartbeat runs this for a row the reader asked to import (or one that
finished while automatic import is on). It scans the folder the push gave the
torrent (`metadataScan` with that path only), waits for Stash's job, finds the
library scene that came out of it, checks that it is the scene the ledger
names — the box row's duration against the file's, and the code in the file or
scene name — and appends the stash-box link.

It must not run as a Stash plugin task: the job queue runs one job at a time,
so a task that waits for the scan it just queued deadlocks (the scan stays
`READY` behind the task). The daemon runs it in a thread instead, where the
queue is free to do the scan.

Policy: the link is only ever appended. An existing link for this source is a
no-op, another source's link is carried through untouched, and a verification
that does not pass stops at the row's current state with the reason recorded —
nothing is written on a guess.
"""

import datetime
import os
import time

from .. import log
from ..store import db, downloads

SCAN_TIMEOUT_SECONDS = 600
DURATION_SLACK_SECONDS = 5
DURATION_SLACK_RATIO = 0.02
MAX_FILES = 100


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


def _split_key(scene_key):
    at = str(scene_key or "").rfind(":")
    if at <= 0:
        return "", ""
    return scene_key[:at], scene_key[at + 1 :]


def _norm(text):
    return "".join(ch for ch in str(text or "").lower() if ch.isalnum())


def _iso_now():
    return datetime.datetime.now(datetime.timezone.utc).strftime(
        "%Y-%m-%dT%H:%M:%SZ"
    )


def _duration_ok(expected, actual):
    """True/False, or None when either side has no duration to compare."""
    expected = int(expected or 0)
    actual = int(round(float(actual or 0)))
    if expected <= 0 or actual <= 0:
        return None
    slack = max(DURATION_SLACK_SECONDS, expected * DURATION_SLACK_RATIO)
    return abs(expected - actual) <= slack


def _code_ok(code, scene, path):
    """Whether the box code appears in the scene's title or this file's name."""
    wanted = _norm(code)
    if len(wanted) < 3:
        return False
    haystack = _norm(scene.get("title")) + " " + _norm(path)
    return wanted in haystack


def candidates(scenes):
    """Every (scene, file) pair under the folder, flattened."""
    out = []
    for scene in scenes or []:
        files = scene.get("files") or []
        if not files:
            continue
        for item in files:
            out.append(
                {
                    "scene": scene,
                    "path": str((item or {}).get("path") or ""),
                    "duration": (item or {}).get("duration"),
                }
            )
    return out


def choose(scenes, code, expected_duration):
    """The one file that is the scene, or None when the match is not clear.

    The folder belongs to one scene, so a single file whose duration agrees is
    the answer; with several files, a duration match or the code in the name
    has to single one out. Two equally good files mean stop, not guess.
    """
    pool = []
    for item in candidates(scenes):
        ok = _duration_ok(expected_duration, item["duration"])
        pool.append(
            {
                **item,
                "duration_ok": ok,
                "code_ok": _code_ok(code, item["scene"], item["path"]),
            }
        )
    if not pool:
        return None
    # A file whose duration plainly disagrees is not this scene (an ad, an
    # extra), unless nothing declares a duration.
    pool = [item for item in pool if item["duration_ok"] is not False]
    if not pool:
        return None
    coded = [item for item in pool if item["code_ok"]]
    if len(coded) == 1:
        return coded[0]
    if len(coded) > 1:
        exact = [item for item in coded if item["duration_ok"] is True]
        return exact[0] if len(exact) == 1 else None
    if len(pool) == 1:
        # No code anywhere: the folder is per scene, so a single file is it
        # when its duration agrees or no duration was recorded.
        return pool[0] if pool[0]["duration_ok"] is not False else None
    exact = [item for item in pool if item["duration_ok"] is True]
    return exact[0] if len(exact) == 1 else None


def _scan(stash, folder):
    data = stash.graphql(
        "mutation($input: ScanMetadataInput!){metadataScan(input:$input)}",
        {"input": {"paths": [folder]}},
    )
    job_id = data.get("metadataScan")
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
        job = data.get("findJob") or {}
        status = str(job.get("status") or "")
        if status == "FINISHED":
            return
        if status in ("FAILED", "CANCELLED", "STOPPING"):
            raise RuntimeError(
                "scan " + status.lower() + ": " + str(job.get("error") or "")
            )
        time.sleep(1.0)
    raise RuntimeError("scan did not finish in time")


def _scenes_under(stash, folder):
    data = stash.graphql(
        "query($f:SceneFilterType,$filter:FindFilterType){"
        "findScenes(scene_filter:$f,filter:$filter){"
        "scenes{ id title files{ path duration } } } }",
        {
            "f": {"path": {"value": folder, "modifier": "INCLUDES"}},
            "filter": {
                "per_page": MAX_FILES,
                "sort": "created_at",
                "direction": "DESC",
            },
        },
    )
    return ((data.get("findScenes") or {}).get("scenes")) or []


def _link(stash, local_id, endpoint, box_id):
    """Appends the link when it is not there; other links are carried over."""
    data = stash.graphql(
        "query($id:ID!){findScene(id:$id){"
        "id stash_ids{ endpoint stash_id updated_at } } }",
        {"id": str(local_id)},
    )
    scene = data.get("findScene") or {}
    links = scene.get("stash_ids") or []
    wanted = (str(endpoint or "").lower(), str(box_id or "").lower())
    merged = []
    for link in links:
        entry = (str(link.get("endpoint") or ""), str(link.get("stash_id") or ""))
        if (entry[0].lower(), entry[1].lower()) == wanted:
            return False
        merged.append(
            {
                "endpoint": entry[0],
                "stash_id": entry[1],
                "updated_at": link.get("updated_at") or _iso_now(),
            }
        )
    merged.append(
        {
            "endpoint": str(endpoint or ""),
            "stash_id": str(box_id or ""),
            "updated_at": _iso_now(),
        }
    )
    stash.graphql(
        "mutation($input:SceneUpdateInput!){sceneUpdate(input:$input){id}}",
        {"input": {"id": str(local_id), "stash_ids": merged}},
    )
    return True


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


def run_one(conn, stash, scene_key, plugin_dir="", path_map=None):
    """Imports one row; the row's status is the only state it keeps."""
    scene_key = str(scene_key or "").strip()
    if not scene_key:
        raise ValueError("scene_key is required")
    row = downloads.get(conn, scene_key)
    if row is None:
        return {"status": "missing"}
    if row["status"] == "downloading" or row["status"] == "untracked":
        return {"status": "not done"}
    stored = str(row["save_path"] or "").rstrip("/\\")
    if not stored:
        stored = os.path.dirname(str(row["content_path"] or ""))
    if not stored:
        return _fail(conn, scene_key, "no folder")
    # The ledger keeps the downloader's own path (the poller claims by it);
    # the scan needs Stash's view of the same folder, named the way the
    # library is configured (a relative stash path rejects the absolute form).
    folder = library_path(map_path(stored, path_map), stash_paths(stash))
    if not folder:
        return _fail(conn, scene_key, "not in library")

    endpoint, box_id = _split_key(scene_key)
    if not endpoint or not box_id:
        return _fail(conn, scene_key, "bad scene key")
    facts = conn.execute(
        "SELECT code, duration FROM scenes WHERE endpoint=? AND box_scene_id=?",
        (endpoint, box_id),
    ).fetchone()
    code = str((facts or (None, None))[0] or "")
    duration = int((facts or (None, 0))[1] or 0)

    downloads.update(
        conn,
        scene_key,
        {"status": "importing", "error": "", "checked_at": db.now_ms()},
    )
    try:
        job_id = _scan(stash, folder)
        _wait_scan(stash, job_id)
        scenes = _scenes_under(stash, folder)
        if not scenes:
            # Nothing under the folder at all: usually Stash cannot see it
            # (another mount than the downloader's), not a failed match.
            return _fail(conn, scene_key, "no files")
        picked = choose(scenes, code, duration)
        if picked is None:
            return _fail(
                conn,
                scene_key,
                "no match ({} candidates)".format(len(scenes)),
            )
        _link(stash, picked["scene"]["id"], endpoint, box_id)
        now = db.now_ms()
        downloads.update(
            conn,
            scene_key,
            {
                "status": "imported",
                "local_id": str(picked["scene"]["id"]),
                "content_path": picked["path"],
                "error": "",
                "imported_at": now,
                "checked_at": now,
            },
        )
        log.info("import {}: imported {}".format(scene_key, picked["scene"]["id"]))
        return {"status": "imported", "local_id": str(picked["scene"]["id"])}
    except Exception as exc:  # noqa: BLE001 - the row records the failure
        return _fail(conn, scene_key, str(exc) or "failed")
