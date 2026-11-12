"""The downloader provider the settings name.

One implementation today, qBittorrent. `push` reads the generic downloader
keys, so a second provider takes the same URL/account/password and source.
"""

from ..errors import PluginError
from . import qbittorrent

PROVIDERS = {"qbittorrent": qbittorrent}
DEFAULT = "qbittorrent"


def name(cfg):
    return str((cfg or {}).get("downloaderType") or DEFAULT).strip().lower()


def provider(cfg):
    chosen = PROVIDERS.get(name(cfg))
    if chosen is None:
        raise PluginError("downloader.unsupported", type=name(cfg))
    return chosen


def endpoint(cfg):
    """The generic downloader values, in the order every provider takes them."""
    cfg = cfg or {}
    return (
        str(cfg.get("downloaderUrl") or "").strip().rstrip("/"),
        str(cfg.get("downloaderUsername") or "").strip(),
        str(cfg.get("downloaderPassword") or "").strip(),
    )


def push(cfg, source, savepath=""):
    url, username, password = endpoint(cfg)
    return provider(cfg).push(url, username, password, source, savepath)
