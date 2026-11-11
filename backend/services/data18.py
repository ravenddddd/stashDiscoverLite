"""data18.com: the photo list for a Western scene.

The scene's data18 page carries a "Photos [N] — Pictures and Videostills"
tab. Its list endpoint returns thumbnail URLs; the full-size file is the same
path with the `/th8/` segment removed. This is a page scrape, not an API: the
endpoint is the one the page's own script loads.

The photo list does not need the age-gate cookie; the image host does need a
data18 Referer, which the image cache sends (`services/images.py`).
"""

import re
import urllib.parse
import urllib.request

SHOTS_MAX = 30
SHOTS_TIMEOUT_S = 10
DATA18_PAGE = "https://www.data18.com"
DATA18_SCENE_RE = re.compile(
    r"data18\.com/scenes/(\d{3,})(?:[-/?#]|$)", re.I
)
# The photo list's <img> URLs: https://cvs.dt18.com/img/3/6/137737/th8/01.jpg
DATA18_THUMB_RE = re.compile(
    r"https://cvs\.dt18\.com/img/[^\"' <>]+/th8/[^\"' <>]+\.jpg", re.I
)


def data18_scene(urls):
    """The numeric scene id from a data18 scene URL, or None."""
    for item in urls or []:
        url = item.get("url") if isinstance(item, dict) else item
        match = DATA18_SCENE_RE.search(str(url or ""))
        if match:
            return match.group(1)
    return None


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
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": "stashDiscover-ravend",
            "X-Requested-With": "XMLHttpRequest",
            "Referer": "{}/scenes/{}".format(DATA18_PAGE, page_id),
        },
    )
    with urllib.request.urlopen(request, timeout=SHOTS_TIMEOUT_S) as response:
        html = response.read().decode("utf-8", "replace")
    urls = []
    for match in DATA18_THUMB_RE.finditer(html):
        full = match.group(0).replace("/th8/", "/")
        if full not in urls:
            urls.append(full)
    return urls[:SHOTS_MAX]


def is_cdn(url):
    """Whether a shot URL is on the data18 image host (hotlink-protected)."""
    try:
        host = (urllib.parse.urlsplit(str(url or "")).hostname or "").lower()
    except ValueError:
        return False
    return host == "dt18.com" or host.endswith(".dt18.com")
