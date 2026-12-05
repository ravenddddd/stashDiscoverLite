"""Whisparr's settings-side operations: the connection check and its options.

The check answers the settings card with one object: the badge's state and
sentence, plus the lists the card's selects need (quality profiles, root
folders) and the plugin-side view of the path mapping. It is also the hard
gate for the integration: a Whisparr that is not v3, a root folder it does not
know, or a mapped path Stash cannot scan keeps the feature from being turned
on.

The values in the payload win over the saved settings: a field that was just
edited is what the reader expects to be tested.
"""

import os
import time
import urllib.parse

from ..core import settings as settings_service
from ..core.errors import PluginError
from ..core.messages import message
from ..services import downloader, downloads_poll, importer, profiles
from ..services import whisparr as whisparr_service
from ..store import db, downloads, fields, schema

DEFAULT_TIMEOUT = 8

_HINTS = {
    "whisparr.keyRejected": "whisparr.keyRejectedHint",
    "whisparr.versionUnsupported": "whisparr.versionUnsupportedHint",
}


def _values(ctx):
    cfg = ctx.config or {}

    def pick(name, key):
        raw = ctx.raw_arg(name, None)
        return str(raw or "") if raw is not None else str(cfg.get(key) or "")

    return {
        "url": pick("url", "whisparrUrl").strip(),
        "key": pick("api_key", "whisparrApiKey").strip(),
        "profile": pick("quality_profile_id", "whisparrQualityProfileId").strip(),
        "root": pick("root_folder", "whisparrRootFolder").strip(),
        "stash_path": pick("stash_path", "whisparrStashPath").strip(),
    }


def _mapping(ctx, stash_path):
    """Whether `stash_path`, as Stash names it, can be scanned from here."""
    if not stash_path:
        return {"path": "", "exists": False, "in_library": False}
    stashes = importer.stash_paths(ctx.stash)
    info = importer.system_info(ctx.stash)
    path = importer.filesystem_path(stash_path, info.get("workingDir"))
    return {
        "path": path,
        "exists": bool(path) and os.path.exists(path),
        "in_library": bool(importer.library_path(stash_path, stashes)),
    }


def _message(exc):
    detail = message(exc.code, **exc.params)
    hint_code = _HINTS.get(exc.code)
    return detail, message(hint_code) if hint_code else None


def test(ctx):
    values = _values(ctx)
    result = {
        "mode": "test_whisparr",
        "state": "fail",
        "detail": None,
        "hint": None,
        "checked_at": int(time.time() * 1000),
        "version": "",
        "quality_profiles": [],
        "root_folders": [],
        "health": [],
        "mapping": _mapping(ctx, values["stash_path"]),
    }
    if not values["url"] or not values["key"]:
        result["detail"] = message("whisparr.missing")
        return result

    cfg = {"whisparrUrl": values["url"], "whisparrApiKey": values["key"]}
    timeout = DEFAULT_TIMEOUT
    try:
        system = whisparr_service.status(cfg, timeout=timeout)
        profiles = whisparr_service.quality_profiles(cfg, timeout=timeout)
        roots = whisparr_service.root_folders(cfg, timeout=timeout)
    except PluginError as exc:
        result["detail"], result["hint"] = _message(exc)
        return result
    try:
        # Whisparr's own warnings are shown, never a reason to fail the check.
        health = whisparr_service.health(cfg, timeout=timeout)
    except Exception:  # noqa: BLE001 - an unreadable health list is not fatal
        health = []

    version = str(system.get("version") or "")
    result["version"] = version
    result["quality_profiles"] = [
        {"id": entry.get("id"), "name": str(entry.get("name") or "")}
        for entry in profiles
    ]
    result["root_folders"] = [
        {"path": str(entry.get("path") or ""), "freeSpace": entry.get("freeSpace")}
        for entry in roots
    ]
    result["health"] = [
        {
            "type": str(entry.get("type") or ""),
            "message": str(entry.get("message") or ""),
        }
        for entry in health
    ]

    if not version.startswith("3."):
        result["detail"] = message(
            "whisparr.versionUnsupported", version=version or "?"
        )
        result["hint"] = message("whisparr.versionUnsupportedHint")
        return result
    profile_ids = {str(entry["id"]) for entry in result["quality_profiles"]}
    if not values["profile"]:
        result["detail"] = message("whisparr.noProfile")
        return result
    if values["profile"] not in profile_ids:
        result["detail"] = message(
            "whisparr.profileUnknown", id=values["profile"]
        )
        return result
    root_paths = {entry["path"] for entry in result["root_folders"]}
    if not values["root"]:
        result["detail"] = message("whisparr.noRootFolder")
        return result
    if values["root"] not in root_paths:
        result["detail"] = message(
            "whisparr.rootFolderUnknown", path=values["root"]
        )
        return result
    mapping = result["mapping"]
    if not values["stash_path"]:
        result["detail"] = message("whisparr.mappingMissing")
        return result
    if not mapping["exists"]:
        result["detail"] = message(
            "whisparr.mappingMissingPath", path=mapping["path"]
        )
        return result
    if not mapping["in_library"]:
        result["detail"] = message(
            "whisparr.mappingNotLibrary", path=mapping["path"]
        )
        return result

    result["state"] = "ok"
    result["detail"] = message(
        "whisparr.ready", host=whisparr_service.host(cfg), version=version
    )
    return result


def _saved(cfg):
    return {
        "profile": str(cfg.get("whisparrQualityProfileId") or "").strip(),
        "root": str(cfg.get("whisparrRootFolder") or "").strip(),
        "stash_path": str(cfg.get("whisparrStashPath") or "").strip(),
    }


def is_stashdb(endpoint):
    """Whisparr v3 identifies a scene by its StashDB id, nothing else."""
    try:
        host = urllib.parse.urlparse(str(endpoint or "")).hostname or ""
    except ValueError:
        return False
    return host.lower() == "stashdb.org"


def _policy(cfg, endpoint, root, stash_path):
    """The import half of the policy, with the Whisparr path mapping on top.

    The downloader policy supplies the group and tags an import writes; its
    own path pair belongs to the downloader namespace, so the Whisparr root →
    Stash mapping replaces it. Without a configured downloader there are no
    policies to read, and the import is a plain scan/metadata import.
    """
    chosen = {}
    provider = downloader.chosen(cfg)
    if provider in downloader.SPECS:
        try:
            chosen = profiles.resolve(cfg, endpoint, None, provider)[0]
        except PluginError:
            chosen = {}
    policy = profiles.row_policy(chosen, "") if chosen else {}
    policy["pathFrom"] = root
    policy["pathTo"] = stash_path
    return policy


def _title(ctx, scene_id):
    title = str(ctx.arg("title", "") or "").strip()
    code = str(ctx.arg("code", "") or "").strip()
    return title or code or str(scene_id)


def push(ctx):
    """Hand one StashDB scene to Whisparr and write its ledger row."""
    cfg = ctx.config or {}
    whisparr_service.require_enabled(cfg)
    saved = _saved(cfg)
    if not saved["profile"]:
        raise PluginError("whisparr.noProfile")
    if not saved["root"]:
        raise PluginError("whisparr.noRootFolder")
    if not saved["stash_path"]:
        raise PluginError("whisparr.mappingMissing")

    endpoint = str(ctx.arg("endpoint", "") or "").strip()
    scene_id = str(ctx.arg("scene_id", "") or "").strip()
    if not endpoint or not scene_id:
        raise PluginError("whisparr.sceneMissing")
    if not is_stashdb(endpoint):
        raise PluginError("whisparr.notStashdb")

    scene_key = fields.stash_key(endpoint, scene_id)
    title = _title(ctx, scene_id)
    conn = db.connect(db.db_path(ctx.plugin_dir))
    try:
        schema.ensure_schema(conn)
        active = downloads.active(conn, scene_key)
        if active is not None:
            if active["provider"] == "whisparr":
                return {
                    "mode": "push_whisparr",
                    "state": active["status"],
                    "movie_id": active["external_id"],
                    "tracked": True,
                }
            raise PluginError(
                "push.alreadyDownloading", status=active["status"]
            )

        policy = _policy(cfg, endpoint, saved["root"], saved["stash_path"])
        movie = whisparr_service.movie_by_stash_id(cfg, scene_id)
        if movie and whisparr_service.movie_file(movie):
            # Whisparr already imported it; only the Stash side is left.
            movie_id = str(movie.get("id") or "")
            status = "importing" if settings_service.auto_scan(cfg) else "done"
            downloads.record(
                conn,
                scene_key,
                "whisparr",
                whisparr_service.base_url(cfg),
                title,
                saved["root"],
                status=status,
                policy=policy,
                external_id=movie_id,
                track_upgrades=True,
            )
            downloads.update(
                conn,
                scene_key,
                {
                    "content_path": whisparr_service.movie_file(movie),
                    "status": status,
                },
            )
            downloads_poll.wake(ctx.plugin_dir)
            return {
                "mode": "push_whisparr",
                "state": status,
                "movie_id": movie_id,
                "tracked": True,
            }

        if movie:
            movie_id = str(movie.get("id") or "")
        else:
            added = whisparr_service.add_movie(
                cfg,
                {
                    "title": title,
                    "foreignId": scene_id,
                    "qualityProfileId": _profile_id(saved["profile"]),
                    "rootFolderPath": saved["root"],
                    "monitored": True,
                    "addOptions": {"searchForMovie": False},
                },
            )
            movie_id = str(added.get("id") or "")
        if not movie_id:
            raise PluginError("whisparr.movieMissing")
        command = whisparr_service.search_movie(
            cfg, _profile_id(movie_id)
        )
        command_id = ""
        if isinstance(command, dict):
            command_id = str(command.get("id") or "")

        downloads.record(
            conn,
            scene_key,
            "whisparr",
            whisparr_service.base_url(cfg),
            title,
            saved["root"],
            status="requested",
            policy=policy,
            external_id=movie_id,
            track_upgrades=True,
        )
        if command_id:
            downloads.update(conn, scene_key, {"command_id": command_id})
        downloads_poll.wake(ctx.plugin_dir)
        return {
            "mode": "push_whisparr",
            "state": "requested",
            "movie_id": movie_id,
            "tracked": True,
        }
    finally:
        conn.close()


def _profile_id(value):
    text = str(value or "").strip()
    try:
        return int(text)
    except ValueError:
        return text


def action(ctx):
    """Cancel or retry one Whisparr row."""
    cfg = ctx.config or {}
    whisparr_service.require_enabled(cfg)
    scene_key = str(ctx.arg("scene_key", "") or "").strip()
    what = str(ctx.arg("action", "") or "").strip().lower()
    if not scene_key:
        raise PluginError("whisparr.sceneMissing")
    conn = db.connect(db.db_path(ctx.plugin_dir))
    try:
        schema.ensure_schema(conn)
        row = downloads.get(conn, scene_key)
        if row is None or row["provider"] != "whisparr":
            raise PluginError("whisparr.rowMissing")
        movie_id = str(row["external_id"] or "")
        now = db.now_ms()
        if what == "cancel":
            queue_id = str(row["queue_id"] or "")
            if not queue_id and movie_id:
                try:
                    entries = whisparr_service.queue(cfg)
                    found = next(
                        (
                            entry
                            for entry in entries
                            if str(entry.get("movieId")) == movie_id
                        ),
                        None,
                    )
                    queue_id = str((found or {}).get("id") or "")
                except PluginError:
                    queue_id = ""
            if queue_id:
                whisparr_service.remove_queue_entry(cfg, queue_id)
            if movie_id:
                whisparr_service.set_monitored(
                    cfg, _profile_id(movie_id), False
                )
            downloads.update(
                conn,
                scene_key,
                {
                    "status": "cancelled",
                    "queue_id": "",
                    "error": "",
                    "checked_at": now,
                },
            )
            return {"mode": "whisparr_action", "state": "cancelled"}
        if what in ("track", "untrack"):
            if not movie_id:
                raise PluginError("whisparr.movieMissing")
            want = what == "track"
            whisparr_service.set_monitored(cfg, _profile_id(movie_id), want)
            downloads.update(
                conn,
                scene_key,
                {
                    "track_upgrades": 1 if want else 0,
                    "checked_at": now,
                },
            )
            return {
                "mode": "whisparr_action",
                "state": row["status"],
                "track_upgrades": want,
            }
        if what == "retry":
            if not movie_id:
                raise PluginError("whisparr.movieMissing")
            whisparr_service.set_monitored(cfg, _profile_id(movie_id), True)
            command = whisparr_service.search_movie(
                cfg, _profile_id(movie_id)
            )
            command_id = ""
            if isinstance(command, dict):
                command_id = str(command.get("id") or "")
            downloads.update(
                conn,
                scene_key,
                {
                    "status": "requested",
                    "command_id": command_id,
                    "error": "",
                    "warnings": "[]",
                    "checked_at": now,
                },
            )
            return {"mode": "whisparr_action", "state": "requested"}
        raise PluginError("whisparr.actionUnknown", action=what)
    finally:
        conn.close()
