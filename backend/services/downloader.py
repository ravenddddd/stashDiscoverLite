"""The downloader provider the settings name.

qBittorrent and Transmission. `push` reads the generic downloader keys, so
both providers take the same URL/account/password and source.
"""

from ..errors import PluginError
from ..settings import downloader_keys, downloader_type
from . import qbittorrent, transmission

PROVIDERS = {"qbittorrent": qbittorrent, "transmission": transmission}
DEFAULT = "qbittorrent"


def name(cfg):
    return downloader_type(cfg)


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


def push(cfg, source, savepath=""):
    url, username, password = endpoint(cfg)
    return provider(cfg).push(url, username, password, source, savepath)
