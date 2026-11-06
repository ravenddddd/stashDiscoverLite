"""r18.dev: the JSON that carries a work's screenshot gallery.

The plugin rewrites the page URL it already has into r18's JSON endpoint; no
content id is derived from the scene code, so a scene without an r18.dev link
simply has no gallery.
"""

import json
import re
import urllib.request

SHOTS_MAX = 30
SHOTS_TIMEOUT_S = 8
R18_DETAIL_BASE = "https://r18.dev/videos/vod/movies/detail/-"
# The page URL carries the id the JSON endpoint uses; the rewrite below is the
# whole extent of "content id" handling.
# r18 ids can carry an underscore (`h_1324skmj00785`); the class has to keep it
# or the scene looks like it has no link and the shot fetch is skipped.
R18_DETAIL_RE = re.compile(
    r"r18\.dev/videos/vod/movies/detail/-/(?:id|combined)=([A-Za-z0-9_-]{2,60})"
)


def r18_json_url(urls):
    """Map an r18.dev page URL from the scene to its JSON endpoint.

    `/detail/-/id=<X>/` -> `/detail/-/combined=<X>/json`.
    """
    for item in urls or []:
        url = item.get("url") if isinstance(item, dict) else item
        match = R18_DETAIL_RE.search(str(url or ""))
        if match:
            return "{}/combined={}/json".format(
                R18_DETAIL_BASE, match.group(1)
            )
    return None


def r18_gallery(json_url):
    """One request to r18.dev; [] means "this work has no gallery"."""
    request = urllib.request.Request(
        json_url, headers={"User-Agent": "stashDiscover-ravend"}
    )
    with urllib.request.urlopen(request, timeout=SHOTS_TIMEOUT_S) as response:
        payload = json.loads(response.read().decode("utf-8", "replace"))
    gallery = payload.get("gallery") if isinstance(payload, dict) else None
    if not isinstance(gallery, list):
        return []
    urls = []
    for entry in gallery[:SHOTS_MAX]:
        # r18 already returns the full-size URL; use it as-is.
        shot = str(
            (entry or {}).get("image_full")
            or (entry or {}).get("image_thumb")
            or ""
        )
        if shot.startswith("https://") and shot not in urls:
            urls.append(shot)
    return urls
