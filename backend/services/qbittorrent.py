"""Pushing a magnet or a .torrent URL to qBittorrent."""

import json
import re

from .. import log, net
from ..errors import PluginError


def session_cookie(headers):
    """qBittorrent ≤5.1 sends `SID=…`, 5.2+ renamed the session cookie to
    `QBT_SID_<port>` (and may split Set-Cookie across header lines). Collect
    every SID-bearing cookie pair instead of hard-coding the old name."""
    lines = []
    try:
        lines = headers.get_all("Set-Cookie") or []
    except AttributeError:
        for key, value in (headers or {}).items():
            if key.lower() == "set-cookie":
                lines.append(value)
    pairs = []
    for line in lines:
        # a server may combine several cookies into one header line
        for part in re.split(r",\s*(?=[^=;,\s]+=)", line or ""):
            match = re.match(r"\s*([^=;,\s]+)=([^;,]*)", part)
            if not match:
                continue
            if "SID" in match.group(1).upper():
                pairs.append(f"{match.group(1)}={match.group(2)}")
    return "; ".join(pairs)


def _login(base_url, username, password):
    status, body, headers = net.request(
        f"{base_url}/api/v2/auth/login",
        method="POST",
        data={"username": username, "password": password},
        timeout=15,
    )
    # qBittorrent ≤5.2: 200 + "Ok."; qBittorrent 5.3: 204 with an empty body
    # and the session cookie in Set-Cookie. Testing for 200 alone turned a
    # successful login into a failure.
    if status == 204 or (status == 200 and body.strip() == "Ok."):
        cookie = session_cookie(headers)
        if cookie:
            return cookie
        raise PluginError("qb.noCookie")
    raise PluginError(
        "qb.loginFailed", status=status, detail=body[:100]
    )


def push(base_url, username, password, source, savepath=""):
    """Add one torrent; raises PluginError unless qBittorrent accepted it."""
    cookie = _login(base_url, username, password)

    form_data = {"urls": source}
    if savepath:
        form_data["savepath"] = savepath

    status, body, _ = net.request(
        f"{base_url}/api/v2/torrents/add",
        method="POST",
        data=form_data,
        headers={"Cookie": cookie},
        timeout=15,
    )
    # qBittorrent ≤5.2 answers 200 with "Ok."/"Fails."; 5.3 answers 202 with a
    # JSON summary, and an empty added_torrent_ids with pending_count > 0 still
    # means the torrent was queued and will appear a moment later. Only a
    # summary where everything failed counts as a failure.
    accepted = 200 <= status < 300
    if accepted and status == 202:
        try:
            summary = json.loads(body)
            accepted = not (
                int(summary.get("failure_count") or 0) > 0
                and int(summary.get("pending_count") or 0) == 0
                and int(summary.get("success_count") or 0) == 0
            )
        except (AttributeError, TypeError, ValueError):
            pass
    elif accepted and status == 200:
        # qBittorrent ≤5.2 answers a rejected add with 200 and "Fails." —
        # the same body `_login` already reads as a failure. An empty or
        # unknown body stays a success: some versions answer 200 with
        # nothing and rejecting them would break those pushes.
        if (body or "").strip().lower().startswith("fail"):
            accepted = False
    if not accepted:
        raise PluginError(
            "qb.addFailed", status=status, detail=body[:200]
        )
    log.info(f"Pushed to qBittorrent: {source[:60]}...")
