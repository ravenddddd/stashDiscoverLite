"""Pushing a magnet or .torrent URL to Transmission over its RPC endpoint.

Transmission has no login call: HTTP Basic auth (or none) guards the RPC
path, and the first request answers 409 with an `X-Transmission-Session-Id`
header that the retry has to echo. A custom reverse-proxy path is accepted as
the full RPC URL.
"""

import base64
import json

from .. import log, net
from ..errors import PluginError

RPC_PATH = "/transmission/rpc"


def rpc_url(base_url):
    """The RPC endpoint: the configured URL or its `/transmission/rpc` tail."""
    url = (base_url or "").strip().rstrip("/")
    if url.endswith("/rpc") or url.endswith("/transmission/rpc"):
        return url
    return url + RPC_PATH


def _headers(session_id, username, password):
    headers = {"Content-Type": "application/json"}
    if session_id:
        headers["X-Transmission-Session-Id"] = session_id
    if username or password:
        token = base64.b64encode(
            "{}:{}".format(username, password).encode("utf-8")
        ).decode("ascii")
        headers["Authorization"] = "Basic " + token
    return headers


def _session_id(headers):
    try:
        return str(headers.get("X-Transmission-Session-Id") or "")
    except AttributeError:
        for key, value in (headers or {}).items():
            if key.lower() == "x-transmission-session-id":
                return str(value or "")
    return ""


def call(base_url, username, password, payload, timeout=15):
    """One RPC call, doing the 409 session handshake once: (status, body)."""
    url = rpc_url(base_url)
    status, body, headers = net.request(
        url,
        method="POST",
        data=json.dumps(payload),
        headers=_headers("", username, password),
        timeout=timeout,
    )
    if status != 409:
        return status, body
    session = _session_id(headers)
    if not session:
        return status, body
    status, body, _ = net.request(
        url,
        method="POST",
        data=json.dumps(payload),
        headers=_headers(session, username, password),
        timeout=timeout,
    )
    return status, body


def _payload(body):
    try:
        data = json.loads(body)
    except ValueError:
        return None
    return data if isinstance(data, dict) else None


def push(base_url, username, password, source, savepath=""):
    """Add one torrent; raises PluginError unless Transmission accepted it."""
    args = {"filename": source}
    if savepath:
        args["download-dir"] = savepath
    status, body = call(
        base_url,
        username,
        password,
        {"method": "torrent-add", "arguments": args},
    )
    data = _payload(body)
    result = str((data or {}).get("result") or "")
    if status != 200 or data is None or result != "success":
        raise PluginError(
            "transmission.addFailed",
            status=status,
            detail=(result or body[:100] or "error"),
        )
    log.info("Transmission accepted the torrent")
