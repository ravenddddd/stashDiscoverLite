"""The media-scraper chain, as the settings page lists it.

Rules are ordered and the first one that answers provides a scene's shots or
trailer. This op is a read of that chain: each rule's media, the cache policy
and the media hosts. A sample source URL rides along for hosts the browser
must reach, so the settings page can run the same connectivity check the modal
uses without inventing a probe URL.
"""

import json
import urllib.parse

from ..services import scrapers


def _host(url):
    try:
        return (urllib.parse.urlsplit(str(url or "")).hostname or "").lower()
    except ValueError:
        return ""


def _samples(conn, limit=2000):
    """One stored source URL per host and media, from the catalog's rows.

    Shots and trailers are kept apart: an image and a preview can share a host
    suffix, and a video probe must not be pointed at a still.
    """
    seen = {"shots": {}, "trailer": {}}
    rows = conn.execute(
        "SELECT shots_json, trailer_url FROM scenes"
        " WHERE shots_json != '[]' OR trailer_url != '' LIMIT ?",
        (limit,),
    ).fetchall()
    for shots_json, trailer_url in rows:
        try:
            shots = json.loads(shots_json or "[]")
        except ValueError:
            shots = []
        for url in shots:
            if not isinstance(url, str) or not url.startswith("http"):
                continue
            host = _host(url)
            if host and host not in seen["shots"]:
                seen["shots"][host] = url
        if isinstance(trailer_url, str) and trailer_url.startswith("http"):
            host = _host(trailer_url)
            if host and host not in seen["trailer"]:
                seen["trailer"][host] = trailer_url
    return seen


def _sample(media, hosts, seen):
    for url in seen[media].values():
        if scrapers.host_matches(url, hosts):
            return url
    return ""


def list_rules(conn, _payload, plugin_dir=None, _stash=None):
    """The ordered rules with their media, policy, hosts and a sample URL."""
    seen = _samples(conn)
    rules = []
    for rule in scrapers.load_rules(plugin_dir or ""):
        entry = {
            "id": str(rule.get("id") or ""),
            "name": str(rule.get("name") or rule.get("id") or ""),
            "order": int(rule.get("order") or 100),
        }
        for media in ("shots", "trailer"):
            spec = rule.get(media) or {}
            if not spec:
                continue
            hosts = [str(host) for host in spec.get("hosts") or []]
            # A trailer with no policy keeps the old behaviour: the backend
            # downloads it on play.
            fallback = "auto" if media == "shots" else "always"
            cache = str(spec.get("cache") or fallback)
            entry[media] = {
                "cache": cache,
                "hosts": hosts,
                "sample": _sample(media, hosts, seen) if cache == "auto" else "",
            }
        rules.append(entry)
    return {"rules": rules}
