"""Identity keys for a scene's URLs.

A film's identity is not its row: the same release is one row per source, and
performers or studios may carry one, two or three source ids. What the sources
do share is the pages a release points at, so a row's identity is the set of
URLs it carries, compared through a normalized key:

    https://www.StashDB.org/scenes/01a1/?x=1  ->  stashdb.org/scenes/01a1

Two rows are the same film when their key sets intersect. The keys are not a
group id: one key may belong to many rows (a series page is a hub), and a film
is the connected component those keys form. Grouping is therefore a query-time
step; see doc/schema.md.

Rules, deliberately simple (no per-site handling yet):

- http and https only; any other scheme cannot be a key.
- The scheme is dropped, so the two are the same page.
- Host is lower-cased, a leading ``www.`` and a default port are dropped.
- Path is lower-cased and its trailing slash is dropped. Path case is
  case-sensitive by the letter of RFC 3986, but between sources it is almost
  always transcription noise, and matching more is worth the rare over-match.
- Query and fragment are dropped (tracking parameters vary by source).
"""

from urllib.parse import urlsplit

# A key is a comparison token, not a stored document; the longest real page
# URLs are well under this.
MAX_KEY_CHARS = 500

_DEFAULT_PORTS = {"http": 80, "https": 443}


def normalize(url):
    """The comparison key for one URL, or ``""`` when it cannot be one."""
    if not isinstance(url, str):
        return ""
    trimmed = url.strip()
    if not trimmed:
        return ""
    try:
        parts = urlsplit(trimmed)
        port = parts.port
    except ValueError:
        return ""
    scheme = parts.scheme.lower()
    if scheme not in _DEFAULT_PORTS:
        return ""
    host = (parts.hostname or "").lower()
    if host.startswith("www."):
        host = host[4:]
    if not host:
        return ""
    if port and port != _DEFAULT_PORTS[scheme]:
        host = "{}:{}".format(host, port)
    path = parts.path.rstrip("/").lower()
    key = host + path
    return key[:MAX_KEY_CHARS]


def key_list(urls):
    """The distinct keys in a scene's URL list.

    Accepts what the store holds: ``[{"url": ..., "site": ...}]`` after
    ``fields.url_list``, or plain strings for rows written before that.
    """
    out = []
    seen = set()
    for item in urls or []:
        url = item.get("url") if isinstance(item, dict) else item
        key = normalize(url)
        if key and key not in seen:
            seen.add(key)
            out.append(key)
    return out


def source_page_key(endpoint, scene_id):
    """The key of a scene's own page on its source, or ``""``.

    A stash-box scene page is ``<web base>/scenes/<id>``. The key earns its
    place when a *different* source lists it: StashDB's record for a film may
    carry ``theporndb.net/scenes/<uuid>``, and ThePornDB's own row may list no
    URLs at all — matching on its derived page is then the only bridge.
    """
    base = (endpoint or "").strip().rstrip("/")
    lowered = base.lower()
    # Longest first: "/api/graphql" also ends with "/graphql".
    for suffix in ("/api/graphql", "/graphql"):
        if lowered.endswith(suffix):
            base = base[: len(base) - len(suffix)]
            break
    scene_id = str(scene_id or "").strip()
    if not base or not scene_id:
        return ""
    return normalize("{}/scenes/{}".format(base, scene_id))


def scene_keys(endpoint, scene_id, urls):
    """Every identity key a catalog row contributes.

    The listed URLs plus the row's own source page, deduplicated. A row with
    neither keeps no keys and therefore matches nothing — the honest outcome
    for a row that says nothing about where it came from.
    """
    keys = key_list(urls)
    page = source_page_key(endpoint, scene_id)
    if page and page not in keys:
        keys.append(page)
    return keys
