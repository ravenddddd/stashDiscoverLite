"""data18.com: the request transport and the image-host check.

The rule engine (`scrapers/data18.yml`) owns the link matching, the photo-list
and the preview parsing; this module keeps what those requests need: one
cookie jar per process entered through the age gate, the page/photo request,
and the stale-cookie frame request. The image/trailer host needs a data18
Referer, which the rules declare.
"""

import http.cookiejar
import urllib.request

SHOTS_TIMEOUT_S = 10
DATA18_PAGE = "https://www.data18.com"
# The age gate and the scene pages only answer a browser-like user agent.
DATA18_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
    " (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36"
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
            # fail and the caller treats it as no result.
            pass
    return _OPENER


def fetch(url, ajax=False, referer=None):
    """One request through the age-gate jar."""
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


def cookie_header(last_media="scene-0"):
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


def fetch_public(url, ajax=False, referer=None, cookie=""):
    """The load page answers the trailer-preload variant when the cookies carry
    a `last_media` that is *not* the current scene; the scene page just set it
    to the current one, so `cookie_header` sends an explicit stale value."""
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
