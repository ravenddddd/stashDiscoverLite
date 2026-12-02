"""The URLs the plugin hands to downloaders, as they may be stored or logged.

A search index answers with a download URL that carries its API key in the
query — Prowlarr and a generic Torznab endpoint append `apikey`, and Jackett
links carry `jackett_apikey`. The key is needed only for the request that
fetches the torrent or hands it to the downloader; a stored ledger row or a
pasted log does not need it, and either copy would leak the indexer key.
"""

import urllib.parse

# Query names that carry a credential, compared case-insensitively. Every
# other parameter is kept, so a redacted URL still names the release.
_SECRET_PARAMS = frozenset({"apikey", "jackett_apikey", "api_key"})


def redact_source(source):
    """`source` with credential query parameters removed.

    A magnet link, a URL with no secret parameter, and anything that is not an
    HTTP(S) URL are returned unchanged. The path, host and every other query
    parameter survive, so a stored row still shows where the release came from.
    """
    text = str(source or "").strip()
    if not text.lower().startswith(("http://", "https://")):
        return text
    try:
        parts = urllib.parse.urlsplit(text)
    except ValueError:
        return text
    pairs = urllib.parse.parse_qsl(parts.query, keep_blank_values=True)
    kept = [
        (name, value)
        for name, value in pairs
        if name.lower() not in _SECRET_PARAMS
    ]
    if len(kept) == len(pairs):
        return text
    return urllib.parse.urlunsplit(
        (
            parts.scheme,
            parts.netloc,
            parts.path,
            urllib.parse.urlencode(kept, doseq=True),
            parts.fragment,
        )
    )
