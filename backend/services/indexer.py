"""The indexer provider the settings name.

One implementation today, Jackett. The facade exists so the search op and the
site/caps lookups ask for "the indexer" rather than Jackett by name; the
provider is chosen by `indexerType` (absent = Jackett), which a later provider
adds to the settings page.
"""

from ..errors import PluginError
from . import jackett

PROVIDERS = {"jackett": jackett}
DEFAULT = "jackett"


def name(cfg):
    return str((cfg or {}).get("indexerType") or DEFAULT).strip().lower()


def provider(cfg):
    chosen = PROVIDERS.get(name(cfg))
    if chosen is None:
        raise PluginError("indexer.unsupported", type=name(cfg))
    return chosen


def require_enabled(cfg):
    return provider(cfg).require_enabled(cfg)


def fetch_indexers(cfg):
    return provider(cfg).fetch_indexers(cfg)


def fetch_caps(cfg, indexers):
    return provider(cfg).fetch_caps(cfg, indexers)


def search(cfg, query, cat="", indexers=None):
    return provider(cfg).search(cfg, query, cat, indexers)
