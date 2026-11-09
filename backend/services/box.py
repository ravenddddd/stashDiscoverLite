"""stash-box GraphQL, from the server.

The crawl used to run in the browser: it had the rate limiter and the page's
session. It lives here now so the page never talks to a source — the browser
passes the configured sources (endpoint and key) with the request to run a
pass, and this module does the HTTP.

Every source speaks stash-box GraphQL; there is no second protocol. A rate
limit is per host and spaced, not parallel: one plugin process can only make
one request at a time anyway, and a source's 429 is a statement about the
whole account.
"""

import json
import time
import urllib.error
import urllib.parse
import urllib.request

# The list and the modal read the same selection: the catalog stores what the
# modal shows, so opening a scene is a local read.
SCENE_FIELDS = (
    "id title code details release_date production_date director duration "
    "urls { url site { name icon category { name sort_order } } } "
    "studio { id name images { url } } "
    "performers { as performer { id name gender birth_date country aliases"
    " images { url } } } "
    "tags { id name } "
    "images { url }"
)

DEFAULT_TIMEOUT = 25
MAX_RETRIES = 3
# Space between two requests to the same host. The web client used 300 ms with
# three in flight; one process in series needs far less.
MIN_INTERVAL = 0.25

_last_request = {}


class BoxError(Exception):
    """A source failure, phrased for the reader."""

    def __init__(self, kind, message):
        super().__init__(message)
        self.kind = kind
        self.message = message


def _base(endpoint):
    """The web base of a source: its endpoint without the GraphQL path."""
    base = (endpoint or "").strip().rstrip("/")
    lowered = base.lower()
    for suffix in ("/api/graphql", "/graphql"):
        if lowered.endswith(suffix):
            return base[: len(base) - len(suffix)]
    return base


def host_of(endpoint):
    try:
        return (urllib.parse.urlsplit(endpoint).hostname or "").lower()
    except ValueError:
        return ""


def _wait_for_slot(endpoint):
    host = host_of(endpoint) or endpoint
    last = _last_request.get(host, 0.0)
    wait = MIN_INTERVAL - (time.monotonic() - last)
    if wait > 0:
        time.sleep(wait)
    _last_request[host] = time.monotonic()


def _retry_after(headers):
    value = headers.get("Retry-After") if headers else None
    try:
        seconds = float(value)
    except (TypeError, ValueError):
        return None
    return max(0.0, min(seconds, 30.0))


def query(box, query_text, variables=None, timeout=DEFAULT_TIMEOUT):
    """One GraphQL call, retried while the source says to wait.

    Returns the `data` object. Everything else raises `BoxError`, whose message
    is what the reader sees: an auth failure says so instead of surfacing as a
    generic network error.
    """
    endpoint = str(box.get("endpoint") or "").strip()
    if not endpoint:
        raise BoxError("config", "source has no endpoint")
    payload = json.dumps(
        {"query": query_text, "variables": variables or {}}
    ).encode("utf-8")
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        # Stash's own user agent keeps a source's rate limiting honest about
        # which client this is.
        "User-Agent": "stashDiscover-ravend",
    }
    api_key = str(box.get("api_key") or box.get("apiKey") or "").strip()
    if api_key:
        headers["ApiKey"] = api_key

    attempt = 0
    while True:
        _wait_for_slot(endpoint)
        request = urllib.request.Request(
            endpoint, data=payload, headers=headers, method="POST"
        )
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                body = response.read().decode("utf-8", errors="replace")
            break
        except urllib.error.HTTPError as error:
            body = (
                error.read().decode("utf-8", errors="replace")
                if error.fp
                else ""
            )
            if error.code == 429 and attempt < MAX_RETRIES:
                wait = _retry_after(error.headers)
                attempt += 1
                time.sleep(wait if wait is not None else 2.0 ** attempt)
                continue
            if error.code in (401, 403):
                raise BoxError(
                    "auth",
                    "Auth failed — check this source's API key"
                    " (HTTP {})".format(error.code),
                )
            if error.code == 429:
                raise BoxError("ratelimit", "HTTP 429, retried {}x".format(attempt))
            raise BoxError("http", "HTTP {}: {}".format(error.code, body[:200]))
        except urllib.error.URLError as error:
            raise BoxError("network", str(error.reason or error))
        except Exception as error:  # a timeout surfaces as OSError here
            raise BoxError("network", "{}: {}".format(type(error).__name__, error))

    try:
        parsed = json.loads(body)
    except ValueError:
        raise BoxError("parse", "non-JSON response")
    if isinstance(parsed, dict) and parsed.get("errors"):
        raise BoxError("graphql", json.dumps(parsed["errors"])[:300])
    return (parsed or {}).get("data") or {}


def scene_page(box, scene_input, timeout=DEFAULT_TIMEOUT):
    """One page of scenes, in the source's order."""
    data = query(
        box,
        "query($input:SceneQueryInput!){queryScenes(input:$input){count"
        " scenes{" + SCENE_FIELDS + "}}}",
        {"input": scene_input},
        timeout,
    )
    return data.get("queryScenes") or {}


def scene_count(box, scene_input, timeout=DEFAULT_TIMEOUT):
    """How many scenes the source says match, without fetching any of them."""
    data = query(
        box,
        "query($input:SceneQueryInput!){queryScenes(input:$input){count}}",
        {"input": scene_input},
        timeout,
    )
    return int((data.get("queryScenes") or {}).get("count") or 0)


def performer_page(box, performer_input, timeout=DEFAULT_TIMEOUT):
    """One page of performers (the trending list reads this)."""
    data = query(
        box,
        "query($input:PerformerQueryInput!){queryPerformers(input:$input){count"
        " performers{id name gender birth_date images{url} scene_count}}}",
        {"input": performer_input},
        timeout,
    )
    return data.get("queryPerformers") or {}


def scene_detail(box, scene_id, timeout=DEFAULT_TIMEOUT):
    data = query(
        box,
        "query($id:ID!){findScene(id:$id){" + SCENE_FIELDS + "}}",
        {"id": scene_id},
        timeout,
    )
    return data.get("findScene")


# The performer page's full profile. Cards only need the basic fields, so this
# selection is used by `box.profile` alone, not by the crawl.
PERFORMER_FIELDS = (
    "id name disambiguation gender birth_date death_date country ethnicity "
    "hair_color eye_color height band_size cup_size waist_size hip_size "
    "breast_type career_start_year career_end_year aliases "
    "tattoos { location description } piercings { location description } "
    "images { url }"
)


def performer_detail(box, performer_id, timeout=DEFAULT_TIMEOUT):
    """One performer's full record, as the source has it."""
    data = query(
        box,
        "query($id:ID!){findPerformer(id:$id){" + PERFORMER_FIELDS + "}}",
        {"id": performer_id},
        timeout,
    )
    return data.get("findPerformer")


# The studio page's full record. The catalog keeps the name and the logo; the
# aliases, the links and the parent relationship are only shown on the page.
# Stash-box studios have no details or tags field.
STUDIO_FIELDS = "id name aliases urls { url } parent { id name } images { url }"


# The tag page's full record. A stash-box tag carries a description, aliases
# and a category; it has no parents or children — those are a local idea.
TAG_FIELDS = "id name description aliases category { id name }"


def tag_detail(box, tag_id, timeout=DEFAULT_TIMEOUT):
    """One tag's full record, as the source has it."""
    data = query(
        box,
        "query($id:ID!){findTag(id:$id){" + TAG_FIELDS + "}}",
        {"id": tag_id},
        timeout,
    )
    return data.get("findTag")


def studio_detail(box, studio_id, timeout=DEFAULT_TIMEOUT):
    """One studio's full record, as the source has it."""
    data = query(
        box,
        "query($id:ID!){findStudio(id:$id){" + STUDIO_FIELDS + "}}",
        {"id": studio_id},
        timeout,
    )
    return data.get("findStudio")
