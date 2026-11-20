"""The downloader provider the settings name.

qBittorrent and Transmission. `push` reads the provider's own keys, so both
stay configured while the type switches; the pushes are the only place the
plugin talks to a downloader.
"""

import base64
import re

from ..core.errors import PluginError
from ..core.settings import DOWNLOADER_KEYS, downloader_keys, downloader_type
from . import qbittorrent, transmission

PROVIDERS = {"qbittorrent": qbittorrent, "transmission": transmission}
DEFAULT = "qbittorrent"
DISPLAY_NAMES = {"qbittorrent": "qBittorrent", "transmission": "Transmission"}


def name(cfg):
    return downloader_type(cfg)


def display_name(cfg):
    """The provider name a toast can say, rather than the settings slug."""
    chosen = name(cfg)
    return DISPLAY_NAMES.get(chosen, chosen)


def provider(cfg):
    chosen = PROVIDERS.get(name(cfg))
    if chosen is None:
        raise PluginError("downloader.unsupported", type=name(cfg))
    return chosen


def endpoint(cfg):
    """The selected provider's values, in the order every provider takes them."""
    cfg = cfg or {}
    url_key, user_key, password_key = downloader_keys(cfg)
    return (
        str(cfg.get(url_key) or "").strip().rstrip("/"),
        str(cfg.get(user_key) or "").strip(),
        str(cfg.get(password_key) or "").strip(),
    )


def push(cfg, source, savepath="", options=None):
    """Add one torrent through the configured provider.

    `options` is the resolved policy's provider half; qBittorrent reads it
    (category, tags, add flags) and never a save path, Transmission ignores it
    in v1 and keeps taking the per-scene folder.
    """
    url, username, password = endpoint(cfg)
    if name(cfg) == "qbittorrent":
        return provider(cfg).push(
            url, username, password, source, "", options
        )
    return provider(cfg).push(url, username, password, source, savepath)


def categories(cfg):
    """The provider's categories and default path, or empty for Transmission."""
    url, username, password = endpoint(cfg)
    chosen = name(cfg)
    if chosen != "qbittorrent":
        return {
            "categories": [],
            "defaultPath": provider(cfg).default_save_path(
                url, username, password
            ),
        }
    return provider(cfg).categories(url, username, password)


def remove_tags(cfg, provider_name, hashes, tags):
    """Drops tags from torrents on the provider that took them; best effort."""
    values = provider_endpoint(cfg, provider_name)
    module = provider_module(provider_name)
    if values is None or module is None:
        return False
    if not hasattr(module, "remove_tags"):
        return False
    url, username, password = values
    try:
        return module.remove_tags(url, username, password, hashes, tags)
    except Exception:
        return False


def provider_endpoint(cfg, name):
    """A named provider's (url, username, password), or None when unset.

    The ledger rows name the provider they were pushed to, so a poll reads
    that provider's own keys rather than the one currently selected for new
    pushes.
    """
    keys = DOWNLOADER_KEYS.get(str(name or "").strip().lower())
    if not keys:
        return None
    cfg = cfg or {}
    url = str(cfg.get(keys[0]) or "").strip().rstrip("/")
    if not url:
        return None
    return (
        url,
        str(cfg.get(keys[1]) or "").strip(),
        str(cfg.get(keys[2]) or "").strip(),
    )


def provider_module(name):
    """The provider module a ledger row names, or None."""
    return PROVIDERS.get(str(name or "").strip().lower())


def default_save_path(cfg):
    """The configured provider's default save path, or "" when unreadable."""
    url, username, password = endpoint(cfg)
    try:
        return provider(cfg).default_save_path(url, username, password)
    except Exception:
        return ""


def torrent_hash_from_source(source):
    """The v1 infohash a magnet names, as lower-case hex; "" otherwise.

    Parsed here rather than asked of the client: an old qBittorrent answers a
    push with "Ok." and no id, while the magnet itself always carries the
    hash.
    """
    text = str(source or "")
    if not text.lower().startswith("magnet:"):
        return ""
    query = text.split("?", 1)[1] if "?" in text else ""
    for part in query.split("&"):
        if not part.lower().startswith("xt="):
            continue
        value = part[3:]
        if not value.lower().startswith("urn:btih:"):
            continue
        raw = value[len("urn:btih:") :]
        if re.fullmatch(r"[0-9a-fA-F]{40}", raw):
            return raw.lower()
        if re.fullmatch(r"[A-Za-z2-7]{32}", raw):
            try:
                return base64.b32decode(raw.upper()).hex()
            except Exception:
                return ""
    return ""


def scene_folder(label):
    """A filesystem-safe folder for one push: `sdl-<label>`.

    The folder is the scene's identity on disk: it is what the ledger matches
    against `save_path` when the client gives no hash, and what the import
    step scans.
    """
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", str(label or "")).strip("-._")
    cleaned = cleaned[:80].strip("-._")
    return "sdl-" + (cleaned or "scene")
