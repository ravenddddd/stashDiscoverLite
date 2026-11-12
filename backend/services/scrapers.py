"""The media scrapers: shots and trailers from ordered rule files.

Rules are authored as YAML and compiled to JSON by the build, so the runtime
needs no YAML library. A rule matches a scene link, fetches named requests,
extracts values (a small JSON path or a regular expression), post-processes
them, and reports what it can provide. The ordered list is global; the first
non-empty result per media wins.

The rule's `probe.backend` request runs first and a failure skips the rule.
`probe.frontend` names the media the page may check before falling back to the
cache; the shots `cache: auto` turns the browser-side probe on, and
`shots.fetch` answers with the policy so the page can run it. Only shots have
a cache policy: Stash's CSP allows images from any host but keeps media to
`blob:`/`self`, so a trailer is always downloaded by the backend.

The only dependency at import time is the stdlib. A future `html.xpath`
extractor may lazily import lxml; nothing else here needs a third-party
package.
"""

import json
import os
import re
import urllib.parse

from .. import log, net
from . import data18

RULES_DIR = "assets/scrapers"
REQUEST_TIMEOUT_S = 25

_PLACEHOLDER_RE = re.compile(r"\{(\w+)\}")
# One parse per process, plugin dir and chain override: a sync pass asks per
# row, and a process never changes its settings.
_RULES: dict = {}
# The reader's order and disabled rules, from the `scraperChain` setting.
# Every plugin call is its own process, so one value per process is enough;
# the entry points set it before any rule is read (`set_chain`).
_CHAIN = {"order": [], "disabled": set()}
# The media scope (`mediaScope`): all, shots, trailers or off. Unset means
# all, so an install that predates the setting keeps scraping.
_MEDIA_SCOPE = "all"
# How shots are delivered (`shotsRoute`): auto with a direct or cache bias,
# or one route only. Unset means the historic behaviour: probe, then cache.
_SHOTS_ROUTE = "prefer-direct"
_ROUTES = ("prefer-direct", "prefer-cache", "direct", "cache")


def rules_path(plugin_dir):
    return os.path.join(plugin_dir, RULES_DIR)


def chain_from_config(config):
    """The `scraperChain` setting as `{order, disabled}`."""
    raw = (config or {}).get("scraperChain")
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except (TypeError, ValueError):
            raw = {}
    if not isinstance(raw, dict):
        raw = {}
    order = []
    for item in raw.get("order") or []:
        value = str(item or "").strip()
        if value and value not in order:
            order.append(value)
    disabled = {
        str(item or "").strip()
        for item in raw.get("disabled") or []
        if str(item or "").strip()
    }
    return {"order": order, "disabled": disabled}


def set_media(config):
    """The media scope and the shot route."""
    global _MEDIA_SCOPE, _SHOTS_ROUTE
    raw = str((config or {}).get("mediaScope") or "").strip().lower()
    _MEDIA_SCOPE = raw if raw in ("all", "shots", "trailers", "off") else "all"
    raw_route = str((config or {}).get("shotsRoute") or "").strip().lower()
    _SHOTS_ROUTE = (
        raw_route if raw_route in _ROUTES else "prefer-direct"
    )


def media_scope():
    return _MEDIA_SCOPE


def shots_route():
    return _SHOTS_ROUTE


def shots_enabled():
    return _MEDIA_SCOPE in ("all", "shots")


def trailers_enabled():
    return _MEDIA_SCOPE in ("all", "trailers")


def set_config(config):
    """Applies both the chain override and the media switch."""
    set_chain(chain_from_config(config))
    set_media(config)


def set_chain(chain):
    """Sets the process's override; tests and entry points call this once."""
    global _CHAIN
    if not isinstance(chain, dict):
        chain = {}
    _CHAIN = {
        "order": [
            str(item)
            for item in chain.get("order") or []
            if str(item or "").strip()
        ],
        "disabled": {
            str(item)
            for item in chain.get("disabled") or []
            if str(item or "").strip()
        },
    }


def current_chain():
    """The override in force, for the settings read."""
    return {
        "order": list(_CHAIN["order"]),
        "disabled": set(_CHAIN["disabled"]),
    }


def load_rules(plugin_dir, include_disabled=False):
    """The rule files in the reader's order; a broken file is skipped.

    Disabled rules are left out unless `include_disabled` is set (the settings
    page still has to list them). Unlisted ids follow the listed ones in the
    rule's own `order`, so a built-in added by an update appears at its place.
    """
    key = (
        plugin_dir or "",
        tuple(_CHAIN["order"]),
        tuple(sorted(_CHAIN["disabled"])),
        bool(include_disabled),
    )
    if key in _RULES:
        return _RULES[key]
    root = rules_path(plugin_dir)
    rules = []
    try:
        names = sorted(os.listdir(root))
    except OSError:
        _RULES[key] = rules
        return rules
    for name in names:
        if not name.endswith(".json"):
            continue
        try:
            with open(os.path.join(root, name), encoding="utf-8") as handle:
                rule = json.load(handle)
        except (OSError, ValueError) as exc:
            log.warn(f"scraper rule {name}: {exc}")
            continue
        if isinstance(rule, dict) and rule.get("id"):
            rules.append(rule)
    rank = {ident: index for index, ident in enumerate(_CHAIN["order"])}

    def sort_key(rule):
        ident = str(rule["id"])
        if ident in rank:
            return (0, rank[ident], 0, "")
        return (1, int(rule.get("order") or 100), 0, ident)

    rules.sort(key=sort_key)
    if not include_disabled:
        rules = [
            rule
            for rule in rules
            if str(rule["id"]) not in _CHAIN["disabled"]
        ]
    _RULES[key] = rules
    return rules


def _url_of(item):
    return str(item.get("url") if isinstance(item, dict) else item or "")


def match_rule(rule, urls):
    """`(link, groups)` for the first link a rule's patterns match, or None."""
    compiled = []
    for pattern in rule.get("match") or []:
        try:
            compiled.append(re.compile(str(pattern)))
        except re.error:
            continue
    for item in urls or []:
        url = _url_of(item)
        for pattern in compiled:
            found = pattern.search(url)
            if found:
                return url, found.groupdict()
    return None


def _fill(template, ctx):
    def repl(match):
        key = match.group(1)
        if key == "url":
            return str(ctx.get("url") or "")
        return str(ctx.get(key, ""))

    return _PLACEHOLDER_RE.sub(repl, str(template or ""))


def _http(url, headers=None, ajax=False, public=False):
    extra = dict(headers or {})
    if ajax:
        extra.setdefault("X-Requested-With", "XMLHttpRequest")
    status, body, _ = net.request(url, headers=extra, timeout=REQUEST_TIMEOUT_S)
    if status != 200:
        raise ValueError(f"HTTP {status}: {body[:120]}")
    return body


def _data18(url, headers=None, ajax=False, public=False):
    """The data18 transport: its age-gate opener and stale-cookie frame."""
    referer = (headers or {}).get("Referer")
    if public:
        return data18.fetch_public(
            url, ajax=ajax, referer=referer, cookie=data18.cookie_header()
        )
    return data18.fetch(url, ajax=ajax, referer=referer)


TRANSPORTS = {"http": _http, "data18": _data18}


def _fetch(rule, spec, ctx):
    """One request; named requests are fetched once per rule run."""
    if isinstance(spec, str):
        name = spec
        request = (rule.get("requests") or {}).get(name) or {}
    else:
        name = ""
        request = spec or {}
    cache = ctx.setdefault("_requests", {})
    key = f"{rule.get('id')}:{name}" if name else ""
    if key and key in cache:
        return cache[key]

    url = _fill(request.get("url"), ctx)
    headers = {
        str(key): _fill(value, ctx)
        for key, value in (request.get("headers") or {}).items()
    }
    transport = str(request.get("transport") or "http").lower()
    fetch = TRANSPORTS.get(transport) or _http
    body = fetch(
        url,
        headers=headers,
        ajax=request.get("ajax") is True,
        public=request.get("public") is True,
    )
    if key:
        cache[key] = body
    return body


def _json_values(data, path):
    current = [data]
    for part in str(path or "").split("."):
        multi = part.endswith("[*]")
        key = part[:-3] if multi else part
        nxt = []
        for node in current:
            if not isinstance(node, dict):
                continue
            value = node.get(key)
            if multi:
                if isinstance(value, list):
                    nxt.extend(value)
            elif value is not None:
                nxt.append(value)
        current = nxt
    return [value for value in current if isinstance(value, str)]


def _extract(spec, body):
    extract = spec.get("extract") or {}
    if "json" in extract:
        data = json.loads(body)
        return _json_values(data, extract["json"])
    if "html_regex" in extract:
        pattern = str(extract["html_regex"] or "")
        try:
            found = re.findall(pattern, body)
        except re.error:
            return []
        values = []
        for item in found:
            if isinstance(item, tuple):
                item = item[0] if item else ""
            if isinstance(item, str) and item:
                values.append(item)
        return values
    return []


def _post(values, spec):
    post = spec.get("post") or {}
    out = []
    for value in values:
        text = value
        for step in post.get("replace") or []:
            regex = str(step.get("regex") or "")
            if not regex:
                continue
            # Rules write `$1`; Python's re.sub wants `\1`.
            with_ = re.sub(
                r"\$(\d+)",
                lambda match: "\\" + match.group(1),
                str(step.get("with") or ""),
            )
            try:
                text = re.sub(regex, with_, text)
            except re.error:
                pass
        if text:
            out.append(text)
    if post.get("unique"):
        seen = set()
        unique = []
        for value in out:
            if value in seen:
                continue
            seen.add(value)
            unique.append(value)
        out = unique
    limit = post.get("limit")
    if isinstance(limit, int) and limit > 0:
        out = out[:limit]
    return out


def _run_media(rule, spec, ctx):
    if "steps" in spec:
        values = []
        for step in spec.get("steps") or []:
            body = _fetch(rule, step.get("from") or step.get("request") or {}, ctx)
            values = _post(_extract(step, body), step)
            if not values:
                return []
            if step.get("as"):
                ctx[str(step["as"])] = values[0]
                continue
            return values
        return []
    body = _fetch(rule, spec.get("from") or spec.get("request") or {}, ctx)
    return _post(_extract(spec, body), spec)


def _probe(rule, ctx):
    """The rule's backend reachability check; a failure skips the rule."""
    probe = (rule.get("probe") or {}).get("backend")
    if not probe:
        return True
    # `probe.backend` is either `{request: <name>}` or an inline request.
    spec = (
        probe["request"]
        if isinstance(probe, dict) and "request" in probe
        else probe
    )
    try:
        _fetch(rule, spec, ctx)
        return True
    except Exception:
        return False


def _rule_context(rule, urls):
    match = match_rule(rule, urls)
    if not match:
        return None
    ctx = {"url": match[0]}
    ctx.update(match[1])
    return ctx


def find(plugin_dir, urls):
    """`(shots, trailer, shots_cache, source, matched)` from the ordered rules."""
    shots = []
    trailer = ""
    shots_cache = ""
    source = ""
    matched = False
    for rule in load_rules(plugin_dir):
        ctx = _rule_context(rule, urls)
        if ctx is None:
            continue
        if not _probe(rule, ctx):
            continue
        # "none" means a shots rule answered with nothing; a rule that only
        # offers a trailer (DMM) leaves the shots source as "nosource". A rule
        # whose media needs the cache is not a shot source in direct-only mode.
        usable_shots = bool(rule.get("shots")) and _shots_rule_usable(rule)
        if usable_shots:
            matched = True
        if not shots and usable_shots:
            try:
                values = _run_media(rule, rule["shots"], ctx)
            except Exception as exc:
                log.warn(f"scraper {rule.get('id')} shots: {exc}")
                values = []
            if values:
                shots = values
                shots_cache = str(rule["shots"].get("cache") or "auto")
                source = str(rule.get("id") or "")
        if not trailer and rule.get("trailer"):
            try:
                values = _run_media(rule, rule["trailer"], ctx)
            except Exception as exc:
                log.warn(f"scraper {rule.get('id')} trailer: {exc}")
                values = []
            if values:
                trailer = values[0]
                source = source or str(rule.get("id") or "")
        if shots and trailer:
            break
    return shots, trailer, shots_cache, source, matched


def matches(plugin_dir, urls):
    """Whether any configured rule matches one of the scene's links."""
    return any(
        _rule_context(rule, urls) is not None for rule in load_rules(plugin_dir)
    )


def _shots_rule_usable(rule):
    """Whether the route can deliver this rule's shots.

    A rule whose stills need the server cache (`cache: always`) cannot answer
    in direct-only mode; an `auto` rule can follow either route.
    """
    if not shots_enabled():
        return False
    policy = str((rule.get("shots") or {}).get("cache") or "auto")
    return not (policy == "always" and _SHOTS_ROUTE == "direct")


def has_shots_source(plugin_dir, urls):
    """Whether a usable rule that provides shots matches a scene link."""
    for rule in load_rules(plugin_dir):
        if (
            rule.get("shots")
            and _shots_rule_usable(rule)
            and _rule_context(rule, urls)
        ):
            return True
    return False


def host_matches(url, hosts):
    """Whether a URL's host is one of the declared suffixes."""
    try:
        host = (urllib.parse.urlsplit(str(url or "")).hostname or "").lower()
    except ValueError:
        return False
    for item in hosts or []:
        suffix = str(item or "").strip().lower().lstrip(".")
        if suffix and (host == suffix or host.endswith("." + suffix)):
            return True
    return False


def shots_policy(plugin_dir, url):
    """The shots rule that owns an image URL's host, with its policy."""
    for rule in load_rules(plugin_dir):
        shots = rule.get("shots") or {}
        if host_matches(url, shots.get("hosts")):
            return {
                "rule": str(rule.get("id") or ""),
                "headers": dict(shots.get("headers") or {}),
                "cache": str(shots.get("cache") or "auto"),
            }
    return None


def image_headers(plugin_dir, url):
    """The download headers a shots rule asks for, or none."""
    policy = shots_policy(plugin_dir or "", url)
    return dict(policy["headers"]) if policy else {}


def shots_cache_for(plugin_dir, urls):
    """The cache policy for a row written before the column existed.

    A rule with `shots.cache: always` still owns the hosts it declares, so a
    stored URL on one of them was localized by the old code too.
    """
    for url in urls or []:
        policy = shots_policy(plugin_dir or "", url)
        if policy and policy["cache"] == "always":
            return "always"
    return "auto"


def trailer_policy(plugin_dir, url):
    """The rule that owns a trailer URL's host, with its download headers."""
    for rule in load_rules(plugin_dir):
        trailer = rule.get("trailer") or {}
        if host_matches(url, trailer.get("hosts")):
            return {
                "rule": str(rule.get("id") or ""),
                "headers": dict(trailer.get("headers") or {}),
            }
    return None


def trailer_only(plugin_dir, urls):
    """The first trailer from the ordered rules, without asking for shots."""
    for rule in load_rules(plugin_dir):
        ctx = _rule_context(rule, urls)
        if ctx is None or not rule.get("trailer"):
            continue
        if not _probe(rule, ctx):
            continue
        try:
            values = _run_media(rule, rule["trailer"], ctx)
        except Exception as exc:
            log.warn(f"scraper {rule.get('id')} trailer: {exc}")
            values = []
        if values:
            return values[0]
    return ""
