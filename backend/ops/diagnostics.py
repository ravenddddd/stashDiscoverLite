"""The settings page's Test button.

Three checks, each returning its own row; the frontend only draws the tick or
cross and never decides success itself:

    jackett      Torznab `t=caps` — the lightest request, but Jackett checks
                 the API key on it too
    qbittorrent  login → app/version, plus the default save path
    stash-box    reads the Stash configuration and counts local performers,
                 deliberately sending no request to any box
"""

import json
import urllib.parse
import xml.etree.ElementTree as ET

from .. import http, logging
from ..i18n import t
from ..services import qbittorrent, torznab


def _host_of(url):
    try:
        return urllib.parse.urlparse(url).netloc or url
    except Exception:
        return url


def _jackett(cfg, zh):
    item = {"key": "jackett", "label": "Jackett", "ok": False,
            "detail": "", "hint": ""}
    url = torznab.normalize_torznab_url(cfg.get("jackettUrl") or "")
    key = (cfg.get("jackettApiKey") or "").strip()
    if not url or not key:
        item["detail"] = t(zh, "URL 或 API Key 未填写",
                           "URL or API key is missing")
        return item
    sep = "&" if "?" in url else "?"
    caps = f"{url}{sep}t=caps&apikey={urllib.parse.quote(key)}"
    status, body, _ = http.request(caps, timeout=15)
    host = _host_of(url)
    if status == 200:
        # caps carries no indexer list (Jackett's caps does not), so a 200 only
        # proves reachability and that the key passed.
        item["ok"] = True
        item["detail"] = t(zh, f"{host} 可达", f"{host} reachable")
        title = ""
        try:
            root = ET.fromstring(body)
            server = root.find("server")
            if server is not None:
                title = server.get("title") or ""
        except ET.ParseError:
            item["hint"] = t(
                zh,
                "返回内容不是 Torznab XML，确认地址指向 Jackett 的 Torznab 接口",
                "The response is not Torznab XML — check that the URL points "
                "at Jackett's Torznab endpoint",
            )
        if title:
            item["detail"] = f"{host} · {title}"
    elif status in (401, 403):
        item["detail"] = t(
            zh, f"API Key 无效（HTTP {status}）", f"API key rejected (HTTP {status})"
        )
        item["hint"] = t(
            zh,
            "用 Jackett 仪表盘右上角的 API Key；Prowlarr 的 key 不通用",
            "Use the API key from the top-right of the Jackett dashboard; a "
            "Prowlarr key will not work",
        )
    elif status == 0:
        item["detail"] = t(zh, f"连不上 {host}", f"Can't reach {host}")
        item["hint"] = body[:150]
    else:
        item["detail"] = f"HTTP {status}"
        item["hint"] = body[:150]
    return item


def _downloader(cfg, zh):
    item = {"key": "qbittorrent", "label": "qBittorrent", "ok": False,
            "detail": "", "hint": ""}
    url = (cfg.get("downloaderUrl") or "").strip().rstrip("/")
    user = (cfg.get("downloaderUsername") or "").strip()
    password = (cfg.get("downloaderPassword") or "").strip()
    dl_type = (cfg.get("downloaderType") or "qbittorrent").strip().lower()
    if dl_type and dl_type != "qbittorrent":
        item["detail"] = t(
            zh, f"暂不支持 {dl_type}", f"{dl_type} is not supported yet"
        )
        return item
    if not url:
        item["detail"] = t(zh, "URL 未填写", "URL is missing")
        return item
    host = _host_of(url)
    status, body, headers = http.request(
        f"{url}/api/v2/auth/login", method="POST",
        data={"username": user, "password": password}, timeout=15,
    )
    if status == 403:
        item["detail"] = t(
            zh, "登录被拒（HTTP 403）", "Login refused (HTTP 403)"
        )
        item["hint"] = t(
            zh,
            "连续登录失败后 qB 会临时封 IP，先在 Web UI 里登录一次解除",
            "qB temporarily bans the IP after repeated failed logins — log in "
            "once in the Web UI to clear it",
        )
        return item
    if status == 0:
        item["detail"] = t(zh, f"连不上 {host}", f"Can't reach {host}")
        item["hint"] = body[:150]
        return item
    # ≤5.2 → 200 "Ok."; 5.3.0 → 204 with an empty body (cookie still set)
    if not (status == 204 or (status == 200 and body.strip() == "Ok.")):
        item["detail"] = t(
            zh, f"登录失败（HTTP {status}）", f"Login failed (HTTP {status})"
        )
        item["hint"] = body[:150] or t(
            zh, "检查用户名与密码", "Check the username and password"
        )
        return item
    cookie = qbittorrent.session_cookie(headers)
    if not cookie:
        item["detail"] = t(
            zh, "登录成功但没有拿到会话 cookie",
            "Logged in but no session cookie came back",
        )
        item["hint"] = t(
            zh,
            "确认 Web UI 地址完整（含端口），且没有被反向代理吞掉 Set-Cookie",
            "Check that the Web UI URL is complete (including the port) and "
            "that no reverse proxy is dropping Set-Cookie",
        )
        return item
    header = {"Cookie": cookie}
    status, body, _ = http.request(
        f"{url}/api/v2/app/version", headers=header, timeout=10
    )
    if status != 200:
        item["detail"] = t(
            zh, f"会话无效（HTTP {status}）", f"Session rejected (HTTP {status})"
        )
        item["hint"] = t(
            zh,
            "登录成功了但后续请求被拒，通常是反代没转发 cookie",
            "Login worked but later requests were refused — usually a reverse "
            "proxy not passing cookies through",
        )
        return item
    version = body.strip() or "?"
    save_path = ""
    status2, body2, _ = http.request(
        f"{url}/api/v2/app/preferences", headers=header, timeout=10
    )
    if status2 == 200:
        try:
            save_path = str((json.loads(body2) or {}).get("save_path") or "")
        except (ValueError, AttributeError):
            pass
    item["ok"] = True
    item["detail"] = f"{host} · qBittorrent {version}"
    if save_path:
        item["hint"] = t(
            zh, f"默认保存路径 {save_path}", f"Default save path {save_path}"
        )
    return item


def _stashboxes(stash, zh):
    """Reads the configuration and the library only — no box request."""
    try:
        data = stash.graphql(
            "{configuration{general{stashBoxes{name endpoint api_key}}}}"
        )
        boxes = (
            ((data.get("configuration") or {}).get("general") or {})
            .get("stashBoxes")
        ) or []
    except Exception as exc:
        return [{
            "key": "stashbox", "label": "stash-box", "ok": False,
            "detail": t(zh, f"读取 Stash 配置失败：{exc}",
                        f"Could not read the Stash configuration: {exc}"),
            "hint": "",
        }]
    if not boxes:
        return [{
            "key": "stashbox", "label": "stash-box", "ok": False,
            "detail": t(zh, "Stash 里没有配置 stash-box",
                        "No stash-box is configured in Stash"),
            "hint": t(zh, "设置 → 元数据提供者 → stash-box 添加并认证",
                      "Settings → Metadata Providers → add and authenticate "
                      "a stash-box"),
        }]
    counts = {}
    try:
        pdata = stash.graphql(
            "{findPerformers(filter:{per_page:-1})"
            "{performers{stash_ids{endpoint stash_id}}}}"
        )
        for performer in (pdata.get("findPerformers") or {}).get(
            "performers"
        ) or []:
            for sid in performer.get("stash_ids") or []:
                ep = (sid.get("endpoint") or "").lower()
                if ep:
                    counts[ep] = counts.get(ep, 0) + 1
    except Exception as exc:
        return [{
            "key": "stashbox", "label": "stash-box", "ok": False,
            "detail": t(zh, f"统计本地演员失败：{exc}",
                        f"Could not count local performers: {exc}"),
            "hint": "",
        }]
    out = []
    for box in boxes:
        ep = (box.get("endpoint") or "").lower()
        n = counts.get(ep, 0)
        has_key = bool((box.get("api_key") or "").strip())
        key_state = t(zh, "已配置 Key" if has_key else "缺少 API Key",
                      "API key set" if has_key else "API key missing")
        count_part = t(zh, f"本地 {n} 位演员带该 box 的 ID",
                       f"{n} performers in your library carry this box's ID")
        out.append({
            "key": "stashbox:" + ep,
            "label": box.get("name") or _host_of(ep),
            "ok": has_key and n > 0,
            "detail": key_state + " · " + count_part,
            "hint": "" if n else t(
                zh,
                "本地还没有演员链接到这个 box，发现页会看不到它的数据",
                "No performer in your library is linked to this box yet, so "
                "the Discover page won't see its data",
            ),
        })
    return out


def run(ctx):
    cfg = ctx.config
    zh = ctx.zh
    items = [_jackett(cfg, zh), _downloader(cfg, zh)]
    items.extend(_stashboxes(ctx.stash, zh))
    logging.info(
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
