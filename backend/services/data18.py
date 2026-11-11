"""data18.com: the photo list and preview trailer for a Western scene.

The scene's data18 page carries a "Photos [N] — Pictures and Videostills"
tab and a short preview mp4. This is a page scrape, not an API: the endpoints
are the ones the page's own scripts load.

The photo list does not need the age-gate cookie, but the scene page does; the
provider keeps one cookie jar per process and enters through `/sys/captcha`.
The image/trailer host needs a data18 Referer, which the callers send.
"""

import http.cookiejar
import re
import urllib.parse
import urllib.request

SHOTS_MAX = 30
SHOTS_TIMEOUT_S = 10
DATA18_PAGE = "https://www.data18.com"
# The photo list takes any user agent, but the age gate and the scene pages
# behind it only answer a browser-like one.
DATA18_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
    " (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36"
)
DATA18_SCENE_RE = re.compile(
    r"data18\.com/scenes/(\d{3,})(?:[-/?#]|$)", re.I
)
# Two photo layouts answer: the old `cvs.dt18.com/img/.../th8/NN.jpg` and the
# new `imb.dt18.com/<shard>/<gallery>/<scene>/th8_2/NN.jpg`. The old full file
# drops `/th8/`; the new one is `<dir>/tNN.jpg`.
DATA18_THUMB_RE = re.compile(
    r"https://(?:cvs\.dt18\.com/img/[^\"' <>]+/th8/"
    r"|imb\.dt18\.com/[^\"' <>]+/th8_2/)[^\"' <>]+\.jpg",
    re.I,
)
DATA18_SINIT_RE = re.compile(r'\$\("#sinit"\)\.load\("([^"]+)"\)')
DATA18_VIDEO_RE = re.compile(r"var videoURL = '([^']+\.mp4[^']*)'")
# The scene page links its gallery as /g/scenes/<page id>/<gallery id>; the
# preview mp4 lives at scenes/<site>/<shard>/<gallery id>/<scene id>.mp4. The
# shard and the scene id are read back from a photo URL (`img/<site>/<shard>/
# <scene id>/...`).
DATA18_GALLERY_RE = re.compile(
    r"data18\.com/g/scenes/\d+/(\d+)", re.I
)

_OPENER = None
_JAR = None


def _opener():
    """One cookie jar per process, entered through the age gate."""
    global _OPENER, _JAR
    if _OPENER is None:
        jar = http.cookiejar.CookieJar()
        _JAR = jar
        _OPENER = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(jar)
        )
        try:
            _OPENER.open(
                urllib.request.Request(
                    DATA18_PAGE + "/sys/captcha",
                    headers={
                        "User-Agent": DATA18_UA,
                        "Accept": (
                            "text/html,application/xhtml+xml,"
                            "application/xml;q=0.9,*/*;q=0.8"
                        ),
                        "Accept-Language": "en-US,en;q=0.9",
                    },
                ),
                timeout=SHOTS_TIMEOUT_S,
            ).read()
        except Exception:
            # The photo list does not need it; a page that does will simply
            # fail and the caller treats it as "no trailer".
            pass
    return _OPENER


def _get(url, ajax=False, referer=None):
    headers = {
        "User-Agent": DATA18_UA,
        "Accept": (
            "text/html,application/xhtml+xml,application/xml;q=0.9,"
            "*/*;q=0.8"
        ),
        "Accept-Language": "en-US,en;q=0.9",
    }
    if ajax:
        headers["X-Requested-With"] = "XMLHttpRequest"
    if referer:
        headers["Referer"] = referer
    with _opener().open(
        urllib.request.Request(url, headers=headers),
        timeout=SHOTS_TIMEOUT_S,
    ) as response:
        return response.read().decode("utf-8", "replace")


def _cookie_header(last_media="scene-0"):
    """The age-gate cookies plus a stale `last_media` for the load page."""
    if _JAR is None:
        return ""
    parts = [
        "{}={}".format(cookie.name, cookie.value)
        for cookie in _JAR
        if cookie.name != "last_media"
    ]
    parts.append("last_media={}".format(last_media))
    return "; ".join(parts)


def _get_public(url, ajax=False, referer=None, cookie=""):
    """The load page answers the trailer-preload variant when the cookies carry
    a `last_media` that is *not* the current scene; the scene page just set it
    to the current one, so `_cookie_header` sends an explicit stale value."""
    headers = {
        "User-Agent": DATA18_UA,
        "Accept": (
            "text/html,application/xhtml+xml,application/xml;q=0.9,"
            "*/*;q=0.8"
        ),
        "Accept-Language": "en-US,en;q=0.9",
    }
    if ajax:
        headers["X-Requested-With"] = "XMLHttpRequest"
    if referer:
        headers["Referer"] = referer
    if cookie:
        headers["Cookie"] = cookie
    with urllib.request.urlopen(
        urllib.request.Request(url, headers=headers),
        timeout=SHOTS_TIMEOUT_S,
    ) as response:
        return response.read().decode("utf-8", "replace")


def data18_page(urls):
    """The data18 scene URL in the link list, slug included, or ""."""
    for item in urls or []:
        url = item.get("url") if isinstance(item, dict) else item
        match = DATA18_SCENE_RE.search(str(url or ""))
        if match:
            return str(url)
    return ""


def data18_scene(urls):
    """The numeric scene id from a data18 scene URL, or None."""
    page = data18_page(urls)
    match = DATA18_SCENE_RE.search(page) if page else None
    return match.group(1) if match else None


def gallery_url(page_id):
    """The photo-list endpoint for one data18 scene id."""
    page_id = str(page_id or "")
    site = page_id[:1]
    scene = page_id[1:]
    if not site.isdigit() or not scene.isdigit():
        return ""
    return (
        "{}/sys/load_scenes_photos.php?s={}&id={}&perms=0".format(
            DATA18_PAGE, site, scene
        )
    )


def gallery(page_id):
    """The scene's full-size photo URLs; [] means the page has no photos.

    The id's first digit is the site segment the endpoint expects (`s=`); the
    rest is the scene id. A scene like `3137737` asks for `s=3&id=137737`.
    """
    url = gallery_url(page_id)
    if not url:
        return []
    html = _get(url, ajax=True, referer="{}/scenes/{}".format(DATA18_PAGE, page_id))
    urls = []
    for match in DATA18_THUMB_RE.finditer(html):
        thumb = match.group(0)
        if "/th8_2/" in thumb:
            full = re.sub(r"/th8_2/(\d+)\.jpg", r"/t\1.jpg", thumb)
        else:
            full = thumb.replace("/th8/", "/")
        if full not in urls:
            urls.append(full)
    return urls[:SHOTS_MAX]


def _shard(gallery_urls):
    for url in gallery_urls or ():
        text = str(url or "")
        match = re.search(
            r"cvs\.dt18\.com/img/\d+/([^/]+)/\d+/", text
        ) or re.search(r"imb\.dt18\.com/([^/]+)/\d+/\d+/", text)
        if match:
            return match.group(1)
    return ""


def _exists(url):
    """Whether a derived trailer URL really exists (the data18 media host
    answers a HEAD with the Referer)."""
    try:
        request = urllib.request.Request(
            url,
            headers={
                "User-Agent": DATA18_UA,
                "Referer": "https://www.data18.com/",
            },
            method="HEAD",
        )
        with urllib.request.urlopen(
            request, timeout=SHOTS_TIMEOUT_S
        ) as response:
            return 200 <= int(getattr(response, "status", 200)) < 300
    except Exception:
        return False


def trailer(page_id, gallery_urls=(), page_url=None):
    """The preview mp4 for one data18 scene, or "".

    The scene page's media frame carries the authoritative `videoURL`; when
    that is missing, the old gallery link plus a photo URL's shard reconstruct
    the same path. The slug page is the canonical one the site's trailer
    preload answers on, so the caller passes the link it already has.
    """
    page_id = str(page_id or "")
    page = page_url or "{}/scenes/{}".format(DATA18_PAGE, page_id)
    try:
        html = _get(page)
    except Exception:
        return ""
    match = DATA18_SINIT_RE.search(html)
    if match:
        load_path = match.group(1)
        load_url = (
            load_path
            if load_path.startswith("http")
            else DATA18_PAGE + load_path
        )
        try:
            loaded = _get_public(
                load_url,
                ajax=True,
                referer=page,
                cookie=_cookie_header(),
            )
        except Exception:
            loaded = ""
        video = DATA18_VIDEO_RE.search(loaded)
        if video:
            return video.group(1)
    gallery = DATA18_GALLERY_RE.search(html)
    shard = _shard(gallery_urls)
    if not gallery or not shard:
        return ""
    site = page_id[:1]
    scene = page_id[1:]
    if not site.isdigit() or not scene.isdigit():
        return ""
    candidate = "https://cvs.dt18.com/scenes/{}/{}/{}/{}.mp4".format(
        site, shard, gallery.group(1), scene
    )
    return candidate if _exists(candidate) else ""


def is_cdn(url):
    """Whether a shot URL is on the data18 image host (hotlink-protected)."""
    try:
        host = (urllib.parse.urlsplit(str(url or "")).hostname or "").lower()
    except ValueError:
        return False
    return host == "dt18.com" or host.endswith(".dt18.com")
