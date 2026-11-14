"""The indexer provider the settings name.

Jackett and Prowlarr today. The facade exists so the search op and the
site/caps lookups ask for "the indexer" rather than a site by name; the
provider is chosen by `indexerType` (absent = Jackett).
"""

from ..core.errors import PluginError
from ..core.settings import indexer_type
from . import jackett, prowlarr

PROVIDERS = {"jackett": jackett, "prowlarr": prowlarr}


def name(cfg):
    return indexer_type(cfg)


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
