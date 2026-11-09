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


def _jackett(cfg):
    # A switched-off integration is not a failure: it is simply not one of the
    # things this test can say anything about.
    if not jackett_enabled(cfg):
        return None
    item = {"key": "jackett", "label": "Jackett", "ok": False,
            "detail": None, "hint": None}
    url = torznab.normalize_torznab_url(cfg.get("jackettUrl") or "")
    key = (cfg.get("jackettApiKey") or "").strip()
    if not url or not key:
        item["detail"] = message("jackett.missing")
        return item
    sep = "&" if "?" in url else "?"
    caps = f"{url}{sep}t=caps&apikey={urllib.parse.quote(key)}"
    status, body, _ = net.request(caps, timeout=15)
    host = _host_of(url)
    if status == 200:
        # caps carries no indexer list (Jackett's caps does not), so a 200 only
        # proves reachability and that the key passed.
        item["ok"] = True
        item["detail"] = message("jackett.reachable", host=host)
        title = ""
        try:
            root = ET.fromstring(body)
            server = root.find("server")
            if server is not None:
                title = server.get("title") or ""
        except ET.ParseError:
            item["hint"] = message("jackett.notXML")
        if title:
            item["detail"] = message(
                "jackett.reachableTitled", host=host, title=title
            )
    elif status in (401, 403):
        item["detail"] = message("jackett.keyRejected", status=status)
        item["hint"] = message("jackett.keyRejectedHint")
    elif status == 0:
        item["detail"] = message("common.unreachable", host=host)
        item["hint"] = _body_hint(body)
    else:
        item["detail"] = message("common.httpStatus", status=status)
        item["hint"] = _body_hint(body)
    return item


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
