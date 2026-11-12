"""The settings page's Test button.

One check, returning its own row; the frontend draws the tick or cross and
turns the message objects into sentences in the UI language:

    qbittorrent  login → app/version, plus the default save path

The indexer is tested through `indexer_check`, which picks Jackett's caps
probe or Prowlarr's status probe from the provider. A stash-box is not tested
either — Stash owns its connection, and this plugin reads the box only through
the cached catalog.

`detail` and `hint` are `{"code", "params"}` objects, or — for a third-party
response body, which is data and not text — a plain string that is shown as-is.
"""

import json
import time
import urllib.parse
import xml.etree.ElementTree as ET

from .. import log, net
from ..messages import message
from ..services import qbittorrent, torznab


def _host_of(url):
    try:
        return urllib.parse.urlparse(url).netloc or url
    except Exception:
        return url


def _body_hint(body):
    """A response body is shown verbatim, or not at all."""
    return body[:150] or None


def _local_name(tag):
    """The element name without its namespace, so torznab's NS is optional."""
    return str(tag).rsplit("}", 1)[-1]


def jackett_probe(url, key, timeout=8):
    """The Torznab `t=caps` check, shared by the manual and the auto test.

    `(ok, detail, hint)`; a missing URL or key fails with the same sentence the
    manual row uses and sends no request. `detail`/`hint` are message objects
    (or a third-party body, shown as-is).
    """
    url = torznab.normalize_torznab_url(url or "")
    key = (key or "").strip()
    if not url or not key:
        return False, message("jackett.missing"), None
    sep = "&" if "?" in url else "?"
    caps = f"{url}{sep}t=caps&apikey={urllib.parse.quote(key)}"
    status, body, _ = net.request(caps, timeout=timeout)
    host = _host_of(url)
    if status == 200:
        # A 200 does not mean success: Torznab answers errors with a 200 and
        # an <error> document (Jackett does for a bad API key), and a wrong
        # host or port can answer with something that is not Torznab at all.
        # The body is what tells them apart.
        try:
            root = ET.fromstring(body)
        except ET.ParseError:
            # A web page (a NAS UI, a proxy login) is not Torznab either.
            return False, message("jackett.notTorznab"), None
        name = _local_name(root.tag)
        if name == "error":
            description = (root.get("description") or "").strip()
            detail = message(
                "jackett.errorResponse",
                description=description or root.get("code") or "error",
            )
            hint = (
                message("jackett.keyRejectedHint")
                if "key" in description.lower()
                else None
            )
            return False, detail, hint
        if name != "caps":
            return False, message("jackett.notTorznab"), None
        server = next(
            (child for child in root if _local_name(child.tag) == "server"),
            None,
        )
        title = (server.get("title") or "") if server is not None else ""
        detail = (
            message("jackett.reachableTitled", host=host, title=title)
            if title
            else message("jackett.reachable", host=host)
        )
        return True, detail, None
    if status in (401, 403):
        return (
            False,
            message("jackett.keyRejected", status=status),
            message("jackett.keyRejectedHint"),
        )
    if status == 0:
        return False, message("common.unreachable", host=host), _body_hint(body)
    return (
        False,
        message("common.httpStatus", status=status),
        _body_hint(body),
    )


def prowlarr_probe(url, key, timeout=8):
    """Prowlarr's `system/status` check, shared by the manual and auto tests.

    `(ok, detail, hint)`. A missing URL fails with the same sentence the manual
    row uses and sends no request; a missing key is allowed (Prowlarr may
    disable authentication for local addresses). A 200 that is not JSON is not
    Prowlarr (a proxy login page, say), so the body decides.
    """
    base = (url or "").strip().rstrip("/")
    for suffix in ("/api/v1", "/api"):
        if base.lower().endswith(suffix):
            base = base[: -len(suffix)].rstrip("/")
    key = (key or "").strip()
    if not base:
        return False, message("prowlarr.missing"), None
    host = _host_of(base)
    status, body, _ = net.request(
        f"{base}/api/v1/system/status",
        headers={"X-Api-Key": key} if key else None,
        timeout=timeout,
    )
    if status == 200:
        try:
            data = json.loads(body)
        except ValueError:
            data = None
        if not isinstance(data, dict):
            return (
                False,
                message("prowlarr.errorResponse", description=body[:150]),
                None,
            )
        version = str(data.get("version") or "?")
        return (
            True,
            message("prowlarr.reachable", host=host, version=version),
            None,
        )
    if status in (401, 403):
        return (
            False,
            message("prowlarr.keyRejected", status=status),
            message("prowlarr.keyRejectedHint"),
        )
    if status == 0:
        return False, message("common.unreachable", host=host), _body_hint(body)
    return (
        False,
        message("common.httpStatus", status=status),
        _body_hint(body),
    )


def qbittorrent_probe(url, user, password, dl_type="qbittorrent", timeout=8):
    """The qBittorrent WebUI login check, shared by the manual and auto tests.

    `(ok, detail, hint)`. The login follows the WebUI API across the versions
    the docs name: qBittorrent >= 5.0 answers the login with 200 "Ok." or, on
    5.3+, 204 with an empty body; both carry the session cookie (SID, then
    QBT_SID_<port>). Only one side of the auth is supported here: username and
    password. The API-key scheme (5.2+) is deliberately not tried.
    """
    url = (url or "").strip().rstrip("/")
    dl_type = (dl_type or "qbittorrent").strip().lower()
    if dl_type and dl_type != "qbittorrent":
        return False, message("downloader.unsupported", type=dl_type), None
    if not url:
        return False, message("downloader.missing"), None
    host = _host_of(url)
    status, body, headers = net.request(
        f"{url}/api/v2/auth/login", method="POST",
        data={"username": user, "password": password}, timeout=timeout,
    )
    if status == 403:
        return (
            False,
            message("qb.loginRefused", status=status),
            message("qb.loginRefusedHint"),
        )
    if status == 0:
        return False, message("common.unreachable", host=host), _body_hint(body)
    if not (status == 204 or (status == 200 and body.strip() == "Ok.")):
        return (
            False,
            message("qb.loginFailed", status=status, detail=body[:100]),
            message("qb.checkCredentials"),
        )
    cookie = qbittorrent.session_cookie(headers)
    if not cookie:
        return False, message("qb.noCookie"), message("qb.noCookieHint")
    header = {"Cookie": cookie}
    status, body, _ = net.request(
        f"{url}/api/v2/app/version", headers=header, timeout=timeout
    )
    if status != 200:
        return (
            False,
            message("qb.sessionRejected", status=status),
            message("qb.sessionRejectedHint"),
        )
    version = body.strip() or "?"
    return True, message("qb.ready", host=host, version=version), None


def _timeout(value, fallback=8):
    try:
        seconds = int(str(value or "").strip())
    except (TypeError, ValueError):
        return fallback
    if seconds <= 0:
        return fallback
    return max(1, min(15, seconds))


def indexer_check(ctx):
    """One indexer check: the provider the payload names, else the saved one.

    The payload's values win over the saved settings (a field that was just
    saved is what gets checked); an explicit empty value is checked as empty
    rather than falling back.
    """
    cfg = ctx.config

    def value(name, *keys, default=""):
        raw = ctx.raw_arg(name, None)
        if raw is not None:
            return str(raw or "")
        for key in keys:
            found = str(cfg.get(key) or "")
            if found:
                return found
        return default

    kind = value("type", "indexerType", default="jackett").strip().lower()
    url_name, key_name = (
        ("prowlarrUrl", "prowlarrApiKey")
        if kind == "prowlarr"
        else ("jackettUrl", "jackettApiKey")
    )
    url = value("url", url_name)
    key = value("key", key_name)
    timeout = _timeout(ctx.raw_arg("timeout", 8))
    if kind == "prowlarr":
        ok, detail, hint = prowlarr_probe(url, key, timeout=timeout)
    elif kind == "jackett":
        ok, detail, hint = jackett_probe(url, key, timeout=timeout)
    else:
        ok, detail, hint = (
            False,
            message("indexer.unsupported", type=kind),
            None,
        )
    return {
        "mode": "test_indexer",
        "state": "ok" if ok else "fail",
        "detail": detail,
        "hint": hint,
        "checked_at": int(time.time() * 1000),
    }


def qbittorrent_check(ctx):
    """One qBittorrent check for the settings row (the automatic test).

    The payload's values win over the saved settings (a field that was just
    saved is what gets checked; an explicit empty value is checked as empty).
    The login plus the version read is two requests; the save path is not
    asked for — the row only needs to know whether it works.
    """
    cfg = ctx.config

    def pick(name, key, default=""):
        raw = ctx.raw_arg(name, None)
        return str(raw or "") if raw is not None else str(cfg.get(key) or default)

    ok, detail, hint = qbittorrent_probe(
        pick("url", "downloaderUrl"),
        pick("username", "downloaderUsername"),
        pick("password", "downloaderPassword"),
        pick("type", "downloaderType", "qbittorrent"),
        timeout=_timeout(ctx.raw_arg("timeout", 8)),
    )
    return {
        "mode": "test_qbittorrent",
        "state": "ok" if ok else "fail",
        "detail": detail,
        "hint": hint,
        "checked_at": int(time.time() * 1000),
    }
