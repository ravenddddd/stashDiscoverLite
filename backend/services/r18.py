"""r18.dev: the JSON that carries a work's screenshot gallery and its preview.

The plugin rewrites the page URL it already has into r18's JSON endpoint; no
content id is derived from the scene code, so a scene without an r18.dev link
simply has no gallery.

The same JSON's `sample_url` is DMM's free preview mp4 — the "DMM trailer" the
todo item named, with r18 serving the URL and DMM hosting the file. A scene
that only links DMM can still ask r18 by the link's `cid`, which is r18's
content id; that lookup is for the preview only, never for shots.
"""

import json
import re
import urllib.parse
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
# A DMM detail page names the content id as `cid=`. It can sit in the path
# (`/detail/=/cid=ipx00123/`) or in the query string. The newer video site
# uses `video.dmm.co.jp/av/content/?id=<content id>`.
DMM_CID_RE = re.compile(
    r"dmm\.(?:co\.jp|com)/[^\"'\s]*?[?&/]cid=([A-Za-z0-9_-]{2,60})", re.I
)
DMM_VIDEO_CID_RE = re.compile(
    r"video\.dmm\.co\.jp/[^\"'\s]*?[?&]id=([A-Za-z0-9_-]{2,60})", re.I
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


def dmm_content_id(urls):
    """The content id in the scene's DMM link, or None."""
    for item in urls or []:
        url = item.get("url") if isinstance(item, dict) else item
        url = str(url or "")
        match = DMM_CID_RE.search(url) or DMM_VIDEO_CID_RE.search(url)
        if match:
            return match.group(1)
    return None


def dmm_json_url(urls):
    """The r18 JSON endpoint for a DMM-only scene, or None.

    DMM itself gates its pages behind a login; r18's JSON is what carries the
    preview URL, and it indexes the same content id.
    """
    content_id = dmm_content_id(urls)
    if not content_id:
        return None
    return "{}/combined={}/json".format(R18_DETAIL_BASE, content_id)


def r18_media(json_url):
    """One request to r18.dev: (full-size screenshots, the preview mp4).

    `[]` means "this work has no gallery"; an empty second item means it has
    no preview. One request answers both, so the shot fetch does not ask twice.
    """
    request = urllib.request.Request(
        json_url, headers={"User-Agent": "stashDiscover-ravend"}
    )
    with urllib.request.urlopen(request, timeout=SHOTS_TIMEOUT_S) as response:
        payload = json.loads(response.read().decode("utf-8", "replace"))
    if not isinstance(payload, dict):
        return [], ""
    gallery = payload.get("gallery")
    urls = []
    for entry in gallery[:SHOTS_MAX] if isinstance(gallery, list) else ():
        # r18 already returns the full-size URL; use it as-is.
        shot = str(
            (entry or {}).get("image_full")
            or (entry or {}).get("image_thumb")
            or ""
        )
        if shot.startswith("https://") and shot not in urls:
            urls.append(shot)
    sample = payload.get("sample_url")
    sample = sample if isinstance(sample, str) and sample.startswith(
        "https://"
    ) else ""
    return urls, sample


def is_sample(url):
    """Whether a URL is a DMM preview mp4 (r18's `sample_url`)."""
    try:
        parts = urllib.parse.urlsplit(str(url or ""))
    except ValueError:
        return False
    host = (parts.hostname or "").lower()
    on_dmm = (
        host == "dmm.co.jp"
        or host.endswith(".dmm.co.jp")
        or host == "dmm.com"
        or host.endswith(".dmm.com")
    )
    return on_dmm and parts.path.lower().endswith(".mp4")
