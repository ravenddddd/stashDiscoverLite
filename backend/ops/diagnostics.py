"""The settings page's Test button.

Two checks, each returning its own row; the frontend draws the tick or cross
and turns the message objects into sentences in the UI language:

    jackett      Torznab `t=caps` — the lightest request, but Jackett checks
                 the API key on it too
    qbittorrent  login → app/version, plus the default save path

A stash-box is not tested here: Stash owns its connection (its own scraper and
metadata-provider checks answer for it), and this plugin reads the box only
through the cached catalog anyway.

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
from ..settings import downloader_enabled, jackett_enabled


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


def _jackett(cfg):
    # A switched-off integration is not a failure: it is simply not one of the
    # things this test can say anything about.
    if not jackett_enabled(cfg):
        return None
    ok, detail, hint = jackett_probe(
        cfg.get("jackettUrl") or "",
        cfg.get("jackettApiKey") or "",
        timeout=15,
    )
    return {"key": "jackett", "label": "Jackett", "ok": ok,
            "detail": detail, "hint": hint}


def _downloader(cfg):
    if not downloader_enabled(cfg):
        return None
    item = {"key": "qbittorrent", "label": "qBittorrent", "ok": False,
            "detail": None, "hint": None}
    url = (cfg.get("downloaderUrl") or "").strip().rstrip("/")
    user = (cfg.get("downloaderUsername") or "").strip()
    password = (cfg.get("downloaderPassword") or "").strip()
    dl_type = (cfg.get("downloaderType") or "qbittorrent").strip().lower()
    if dl_type and dl_type != "qbittorrent":
        item["detail"] = message("downloader.unsupported", type=dl_type)
        return item
    if not url:
        item["detail"] = message("downloader.missing")
        return item
    host = _host_of(url)
    status, body, headers = net.request(
        f"{url}/api/v2/auth/login", method="POST",
        data={"username": user, "password": password}, timeout=15,
    )
    if status == 403:
        item["detail"] = message("qb.loginRefused", status=status)
        item["hint"] = message("qb.loginRefusedHint")
        return item
    if status == 0:
        item["detail"] = message("common.unreachable", host=host)
        item["hint"] = _body_hint(body)
        return item
    # ≤5.2 → 200 "Ok."; 5.3.0 → 204 with an empty body (cookie still set)
    if not (status == 204 or (status == 200 and body.strip() == "Ok.")):
        item["detail"] = message(
            "qb.loginFailed", status=status, detail=body[:100]
        )
        item["hint"] = message("qb.checkCredentials")
        return item
    cookie = qbittorrent.session_cookie(headers)
    if not cookie:
        item["detail"] = message("qb.noCookie")
        item["hint"] = message("qb.noCookieHint")
        return item
    header = {"Cookie": cookie}
    status, body, _ = net.request(
        f"{url}/api/v2/app/version", headers=header, timeout=10
    )
    if status != 200:
        item["detail"] = message("qb.sessionRejected", status=status)
        item["hint"] = message("qb.sessionRejectedHint")
        return item
    version = body.strip() or "?"
    item["ok"] = True
    item["detail"] = message("qb.ready", host=host, version=version)
    status2, body2, _ = net.request(
        f"{url}/api/v2/app/preferences", headers=header, timeout=10
    )
    if status2 == 200:
        try:
            save_path = str((json.loads(body2) or {}).get("save_path") or "")
        except (ValueError, AttributeError):
            save_path = ""
        if save_path:
            item["hint"] = message("qb.savePath", path=save_path)
    return item


def _timeout(value, fallback=8):
    try:
        seconds = int(str(value or "").strip())
    except (TypeError, ValueError):
        return fallback
    if seconds <= 0:
        return fallback
    return max(1, min(15, seconds))


def jackett_check(ctx):
    """One Jackett check for the settings row (the automatic test).

    The payload's values win over the saved settings — a field that was just
    saved is what gets checked — and an explicit empty value is checked as
    empty rather than falling back. One caps request, a short timeout, and
    nothing else is touched.
    """
    cfg = ctx.config
    raw_url = ctx.raw_arg("url", None)
    raw_key = ctx.raw_arg("key", None)
    url = cfg.get("jackettUrl") or "" if raw_url is None else str(raw_url or "")
    key = (
        cfg.get("jackettApiKey") or ""
        if raw_key is None
        else str(raw_key or "")
    )
    ok, detail, hint = jackett_probe(
        str(url), str(key), timeout=_timeout(ctx.raw_arg("timeout", 8))
    )
    return {
        "mode": "test_jackett",
        "state": "ok" if ok else "fail",
        "detail": detail,
        "hint": hint,
        "checked_at": int(time.time() * 1000),
    }


def run(ctx):
    items = [
        item
        for item in (_jackett(ctx.config), _downloader(ctx.config))
        if item is not None
    ]
    log.info(
        "connection test → "
        + ", ".join(
            "{}={}".format(item["label"], "ok" if item["ok"] else "fail")
            for item in items
        )
    )
    return {
        "mode": "test",
        "ok": all(item["ok"] for item in items),
        "items": items,
    }
