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

from ..core.errors import PluginError
from ..core.messages import message
from ..services import importer
from ..services import whisparr as whisparr_service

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
