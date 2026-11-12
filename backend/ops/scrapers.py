"""The media-scraper chain, as the settings page lists it.

Rules are ordered and the first one that answers provides a scene's shots or
trailer. This op is a read of that chain: each rule's media, the shots cache
policy and the media hosts. A shots sample rides along so the settings page can
run the same browser check the modal uses without inventing a probe URL; a
trailer has hosts only, because the backend always downloads it.
"""

import concurrent.futures
import json
import urllib.parse

from .. import net
from ..services import scrapers

CHECK_TIMEOUT_S = 6
# Some hosts answer 403 to anything that is not browser-shaped; a status is
# all this check wants.
CHECK_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
    " (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36"
)


def _host(url):
    try:
        return (urllib.parse.urlsplit(str(url or "")).hostname or "").lower()
    except ValueError:
        return ""


def _samples(conn, limit=2000):
    """One stored media URL per host, shots first.

    A bare host root is not always an endpoint (`pics.dmm.co.jp/` and
    `dt18.com/` refuse it while their media paths answer), so the connectivity
    check should use a real file. A still is preferred over a preview: the
    preview URL is signed and may have expired.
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


def _sample(hosts, seen):
    for url in seen["shots"].values():
        if scrapers.host_matches(url, hosts):
            return url
    return ""


def list_rules(conn, _payload, plugin_dir=None, stash=None):
    """The ordered rules with their media, policy, hosts and a shots sample."""
    seen = _samples(conn)
    disabled = scrapers.current_chain()["disabled"]
    rules = []
    for rule in scrapers.load_rules(plugin_dir or "", include_disabled=True):
        ident = str(rule.get("id") or "")
        entry = {
            "id": ident,
            "name": str(rule.get("name") or ident),
            "order": int(rule.get("order") or 100),
            "enabled": ident not in disabled,
        }
        shots = rule.get("shots")
        if shots:
            hosts = [str(host) for host in shots.get("hosts") or []]
            cache = str(shots.get("cache") or "auto")
            entry["shots"] = {
                "cache": cache,
                "hosts": hosts,
                "sample": _sample(hosts, seen) if cache == "auto" else "",
            }
        trailer = rule.get("trailer")
        if trailer:
            entry["trailer"] = {
                "hosts": [str(host) for host in trailer.get("hosts") or []],
            }
        rules.append(entry)
    return {"rules": rules}


def _rule_hosts(rule):
    for media in ("shots", "trailer"):
        spec = rule.get(media) or {}
        for host in spec.get("hosts") or []:
            value = str(host or "").strip().lstrip(".")
            if value:
                yield value


def _probe_url(host, samples):
    """A stored file on the host, or the host root when none is stored."""
    for media in ("shots", "trailer"):
        for url in samples[media].values():
            if scrapers.host_matches(url, [host]):
                return url
    return "https://" + host + "/"


def _check_host(target):
    host, url = target
    status, _body, _headers = net.request(
        url,
        method="HEAD",
        headers={"User-Agent": CHECK_UA},
        timeout=CHECK_TIMEOUT_S,
    )
    # Any HTTP answer proves the Stash host can reach it; status 0 is the
    # connection that never happened.
    return host, {"ok": status != 0, "status": status}


def check_rules(conn, payload, plugin_dir=None, stash=None):
    """Reach each media host from the Stash host, one HEAD apiece.

    `payload.hosts` narrows the pass to the hosts the caller has no answer
    for; a caller that omits it (the settings button) checks every declared
    host.
    """
    samples = _samples(conn)
    declared = []
    for rule in scrapers.load_rules(plugin_dir or "", include_disabled=True):
        for host in _rule_hosts(rule):
            if host not in declared:
                declared.append(host)
    if not declared:
        return {"hosts": {}}
    wanted = payload.get("hosts")
    if isinstance(wanted, list):
        requested = {
            str(host or "").strip().lstrip(".") for host in wanted
        }
        hosts = [host for host in declared if host in requested]
    else:
        hosts = declared
    if not hosts:
        return {"hosts": {}}
    targets = [(host, _probe_url(host, samples)) for host in hosts]
    # A blocked host costs the timeout; four at a time keeps the page waiting
    # for one round instead of one per host.
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        results = dict(pool.map(_check_host, targets))
    return {"hosts": results}
