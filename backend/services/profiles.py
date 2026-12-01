"""The named download policies a push resolves to.

A policy is one JSON record in the `downloadProfiles` setting: the qB
category (and optional tags), the three qB add flags, the downloader-path →
library-path mapping, and the import actions (a Stash group and Stash tags).
A source names the policy it uses in the policy's own `sources` list, so the
mapping is edited where the policy is; a source belongs to at most one policy.

The built-in default policy exists so every push resolves to something: it
carries the old per-provider import-path pair (before this existed, that pair
was the only mapping) and is what an unclaimed source uses. That fallback is
compatibility code and is deleted before the release, together with the two
old settings keys.
"""

import json

from ..core import log
from ..core import settings as settings_service
from ..core.errors import PluginError
from .downloader import specs as downloader_specs

BUILTIN_ID = "default"


def _text(value):
    return str(value or "").strip()


def _flag(value, default=False):
    if isinstance(value, bool):
        return value
    raw = str(value or "").strip().lower()
    if not raw:
        return default
    return raw in ("true", "1", "yes", "on")


def _list(value):
    if not isinstance(value, list):
        return []
    return [_text(item) for item in value if _text(item)]


def _normalise(raw):
    """One stored record, with every field defaulted; None when unusable."""
    if not isinstance(raw, dict):
        return None
    name = _text(raw.get("name"))
    profile_id = _text(raw.get("id")) or name
    if not profile_id or not name:
        return None
    provider = _text(raw.get("provider")).lower()
    if provider not in downloader_specs.SPECS:
        # A record with no provider or one this build does not know belongs
        # to no list; keeping it would only resurface under the wrong one.
        log.warn(
            "downloader profiles: dropping an invalid provider: {}".format(
                provider or "(none)"
            )
        )
        return None
    return {
        "id": profile_id,
        "name": name,
        # Policies belong to one downloader: qB's category/flags and
        # Transmission's directory/flags are not interchangeable.
        "provider": provider,
        # The default is built in even if an older save omitted the flag; it
        # is the only record the editor never deletes.
        "builtin": profile_id == BUILTIN_ID or bool(raw.get("builtin")),
        "category": _text(raw.get("category")),
        "downloadDir": _text(raw.get("downloadDir")),
        "tags": _text(raw.get("tags")),
        "startNow": _flag(raw.get("startNow"), True),
        "sequential": _flag(raw.get("sequential"), False),
        "firstLast": _flag(raw.get("firstLast"), False),
        "pathFrom": _text(raw.get("pathFrom")),
        "pathTo": _text(raw.get("pathTo")),
        "groupId": _text(raw.get("groupId")),
        "groupName": _text(raw.get("groupName")),
        "tagIds": _list(raw.get("tagIds")),
        "sources": [
            endpoint.lower() for endpoint in _list(raw.get("sources"))
        ],
    }


def _builtin(cfg, provider):
    """The empty fallback policy for one provider."""
    return {
        "id": BUILTIN_ID,
        "name": "Default",
        "builtin": True,
        "provider": provider,
        "category": "",
        "downloadDir": "",
        "tags": "",
        "startNow": True,
        "sequential": False,
        "firstLast": False,
        "pathFrom": "",
        "pathTo": "",
        "groupId": "",
        "groupName": "",
        "tagIds": [],
        "sources": [],
    }


def _stored(cfg):
    raw = settings_service.text(cfg, "downloadProfiles")
    try:
        data = json.loads(raw) if raw else []
    except ValueError:
        data = []
    if not isinstance(data, list):
        return []
    return [
        profile for profile in (_normalise(item) for item in data) if profile
    ]


def all_profiles(cfg, provider=""):
    """One downloader's policies, with its built-in default first.

    The two downloaders' policies never mix: a qBittorrent policy's category
    has no meaning to Transmission and vice versa, so each side sees only its
    own list and its own fallback.
    """
    wanted = str(provider or "").strip().lower()
    if wanted not in downloader_specs.SPECS:
        return []
    profiles = [
        profile
        for profile in _stored(cfg)
        if profile["provider"] == wanted
    ]
    if any(profile["id"] == BUILTIN_ID for profile in profiles):
        return profiles
    return [_builtin(cfg, wanted)] + profiles


def find(cfg, profile_id, provider=""):
    wanted = _text(profile_id)
    if not wanted:
        return None
    for profile in all_profiles(cfg, provider):
        if profile["id"] == wanted:
            return profile
    return None


def resolve(cfg, endpoint, profile_id=None, provider=""):
    """The policy one push uses, and why: (profile, "manual"|"source"|"default").

    Manual first (the dialog's pick), then the policy that lists the endpoint
    in its sources, then the built-in default.
    """
    if str(provider or "").strip().lower() not in downloader_specs.SPECS:
        raise PluginError("downloader.notConfigured")
    chosen = find(cfg, profile_id, provider)
    if chosen is not None:
        return chosen, "manual"
    endpoint_key = _text(endpoint).lower()
    if endpoint_key:
        for profile in all_profiles(cfg, provider):
            if profile["builtin"]:
                continue
            if endpoint_key in profile["sources"]:
                return profile, "source"
    # The default may be stored and edited like any other policy; the derived
    # one is only the first-use seed.
    fallback = next(
        (
            profile
            for profile in all_profiles(cfg, provider)
            if profile["id"] == BUILTIN_ID
        ),
        None,
    )
    return fallback or _builtin(cfg, provider), "default"


def mapping(profile):
    """The (from, to) pair a resolved policy carries (already normalised)."""
    profile = profile or {}
    return (
        _text(profile.get("pathFrom")),
        _text(profile.get("pathTo")),
    )


def label_values(profile, claim_tag=""):
    """The policy's free labels, plus the claim tag when one is needed."""
    tags = [
        tag.strip()
        for tag in _text((profile or {}).get("tags")).split(",")
        if tag.strip()
    ]
    if claim_tag and claim_tag not in tags:
        tags.append(claim_tag)
    return tags


def row_policy(profile, claim_tag=""):
    """The resolved values recorded on the ledger row at push time."""
    profile = profile or {}
    return {
        "profile": _text(profile.get("name")),
        "pathFrom": _text(profile.get("pathFrom")),
        "pathTo": _text(profile.get("pathTo")),
        "groupId": _text(profile.get("groupId")),
        "groupName": _text(profile.get("groupName")),
        "tagIds": json.dumps(_list(profile.get("tagIds"))),
        "claimTag": _text(claim_tag),
    }
