"""Downloading cover and performer images into the plugin's own asset folder.

The backend fetches them so the request leaves from the Stash host (and
therefore uses that host's network and proxy), and so the browser never asks
the box CDN directly. The ledger that decides what to keep is `store/images`.
"""

import os
import urllib.parse
import urllib.request

IMAGE_MAX_BYTES = 4 * 1024 * 1024
IMAGE_TIMEOUT_S = 15
IMAGE_UA = "stashDiscover-ravend"
IMAGE_EXT = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    # Site icons: some boxes serve them as favicons, not as png/webp. The
    # category requests take the file as it comes; a browser renders `.ico`
    # in an `<img>` fine.
    "image/x-icon": "ico",
    "image/vnd.microsoft.icon": "ico",
    "image/svg+xml": "svg",
    "image/avif": "avif",
}


def asset_root(plugin_dir):
    """assets/ inside the plugin directory, with the cache folder present."""
    root = os.path.join(plugin_dir, "assets")
    os.makedirs(os.path.join(root, "cache"), exist_ok=True)
    return root


def _image_headers(url):
    """The headers one image host needs.

    data18's image CDN refuses a hotlink without a data18 Referer; the other
    hosts take the plugin's own user agent and nothing else.
    """
    headers = {"User-Agent": IMAGE_UA, "Accept": "image/*"}
    try:
        host = (urllib.parse.urlsplit(url).hostname or "").lower()
    except ValueError:
        host = ""
    if host == "dt18.com" or host.endswith(".dt18.com"):
        headers["Referer"] = "https://www.data18.com/"
    return headers


def image_fetch(url):
    """Download one image; kept separate so tests can replace it."""
    request = urllib.request.Request(url, headers=_image_headers(url))
    with urllib.request.urlopen(request, timeout=IMAGE_TIMEOUT_S) as response:
        content_type = (response.headers.get("Content-Type") or "")
        content_type = content_type.split(";")[0].strip().lower()
        ext = IMAGE_EXT.get(content_type)
        if not ext:
            raise ValueError("unsupported image type: {}".format(content_type))
        data = response.read(IMAGE_MAX_BYTES + 1)
    if not data:
        raise ValueError("empty image")
    if len(data) > IMAGE_MAX_BYTES:
        raise ValueError("image too large")
    return data, content_type, ext
