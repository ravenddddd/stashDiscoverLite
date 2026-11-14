"""Jackett as the user configured it: indexers, caps and the search itself."""

import concurrent.futures
import urllib.parse

from ..adapters import net
from ..core import log
from ..core.errors import PluginError
from ..core.settings import (
    indexer_enabled,
    indexer_key,
    indexer_timeout,
    indexer_url,
)
from . import torznab


def endpoint(cfg):
    return (
        torznab.normalize_torznab_url(indexer_url(cfg)),
        indexer_key(cfg),
    )


def require_enabled(cfg):
    """The settings switch, checked before any request is made."""
    if not indexer_enabled(cfg):
        raise PluginError("indexer.disabled")


def fetch_indexers(cfg):
    """The configured indexers, so the advanced panel can list sites before
    the first search. `t=indexers` is part of the Torznab surface and takes
    the same API key as the search; a failure returns an empty list."""
    jackett_url, jackett_key = endpoint(cfg)
    if not indexer_enabled(cfg) or not jackett_url or not jackett_key:
        return []
    sep = "&" if "?" in jackett_url else "?"
    url = (
        f"{jackett_url}{sep}apikey={urllib.parse.quote(jackett_key)}"
        "&t=indexers&configured=true"
    )
    status, body, _ = net.request(url, timeout=20)
    if status != 200:
        log.warn(f"Jackett indexers: HTTP {status}")
        return []
    indexers = torznab.parse_indexers(body)
    log.info(f"Jackett indexers: {len(indexers)} configured")
    return indexers


def fetch_caps(cfg, indexers):
    """The categories of the requested indexers.

    One request per site, a few at a time; a site that fails simply reports no
    categories and the panel can still use the others.
    """
    jackett_url, jackett_key = endpoint(cfg)
    indexers = torznab.sanitize_indexers(indexers)
    if (
        not indexer_enabled(cfg)
        or not jackett_url
        or not jackett_key
        or not indexers
    ):
        return {}

    targets = {}
    for indexer_id in indexers:
        target = torznab.indexer_url(jackett_url, indexer_id)
        if target is not None:
            targets[indexer_id] = target

    def fetch(item):
        indexer_id, target = item
        sep = "&" if "?" in target else "?"
        url = f"{target}{sep}apikey={urllib.parse.quote(jackett_key)}&t=caps"
        status, body, _ = net.request(url, timeout=20)
        if status != 200:
            log.warn(f"Jackett caps {indexer_id}: HTTP {status}")
            return indexer_id, []
        return indexer_id, torznab.parse_caps(body)

    caps = {}
    items = list(targets.items())
    if len(items) > 1:
        with concurrent.futures.ThreadPoolExecutor(
            max_workers=min(4, len(items))
        ) as pool:
            for indexer_id, categories in pool.map(fetch, items):
                caps[indexer_id] = categories
    else:
        for item in items:
            indexer_id, categories = fetch(item)
            caps[indexer_id] = categories

    log.info(f"Jackett caps: {len(caps)} indexer(s)")
    return caps


def search(cfg, query, cat="", indexers=None):
    """One Torznab query per selected site, merged and deduped by infohash."""
    jackett_url, jackett_key = endpoint(cfg)
    # Aggregate searches on a NAS or a slow indexer often take over 30s; 30s
    # timed out reliably, so the default is 120. The key is not on the settings
    # page — nobody tunes it in practice — but configurePlugin can still set it
    # for a setup that needs longer.
    jackett_timeout = indexer_timeout(cfg)

    if not jackett_url or not jackett_key:
        raise PluginError("indexer.notConfigured")

    log.info(f"Jackett endpoint: {jackett_url}")

    cat = torznab.sanitize_cat(cat)
    indexers = torznab.sanitize_indexers(indexers)
    targets = []
    for indexer_id in indexers:
        target = torznab.indexer_url(jackett_url, indexer_id)
        if target is None:
            targets = []
            break
        targets.append(target)
    if not targets:
        targets = [jackett_url]
    per_limit = (
        max(10, torznab.SEARCH_RESULT_LIMIT // len(targets))
        if len(targets) > 1
        else torznab.SEARCH_RESULT_LIMIT
    )
    urls = [
        torznab.search_url(target, jackett_key, query, cat, per_limit)
        for target in targets
    ]

    log.info(f"Jackett search: {query} ({len(urls)} request(s))")
    results = []
    failures = []

    def fetch(url):
        return net.request(url, timeout=jackett_timeout)

    # One request per selected indexer; run a few at a time like Jackett's own
    # aggregate search, so ten sites do not add up to ten timeouts.
    if len(urls) > 1:
        with concurrent.futures.ThreadPoolExecutor(
            max_workers=min(4, len(urls))
        ) as pool:
            responses = list(pool.map(fetch, urls))
    else:
        responses = [fetch(urls[0])]
    for status, body, _ in responses:
        if status != 200:
            failures.append(f"HTTP {status}: {body[:120]}")
            continue
        results.extend(torznab.parse_torznab(body))
    if not results and failures:
        raise PluginError("indexer.requestFailed", detail=failures[0])
    if failures:
        log.warn(f"Jackett: {len(failures)} of {len(urls)} request(s) failed")
    results = torznab.dedupe_results(results)
    # count is the total before slicing: the payload is capped at
    # SEARCH_RESULT_LIMIT, and reporting the total as `count` once made the
    # header say 230 results while the list showed a few.
    total = len(results)
    shown = results[: torznab.SEARCH_RESULT_LIMIT]
    log.info(f"Jackett returned {total} results (showing {len(shown)})")
    return {
        "mode": "search",
        "query": query,
        "count": total,
        "shown": len(shown),
        "truncated": total > torznab.SEARCH_RESULT_LIMIT,
        "results": shown,
    }
