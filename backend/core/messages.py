"""Every message the backend can send, by code and parameter names.

The backend holds no human text. A message is `{"code": ..., "params": {...}}`
and the frontend looks it up under `server.<code>` in its own catalogs, so the
four interface languages stay in one place and the backend has nothing to
translate.

`PARAMS` is the contract: a handler that invents a code, drops a parameter or
passes an extra one fails here rather than showing a malformed sentence.
"""

PARAMS = {
    # Errors (raised, then printed as one JSON object in the error channel).
    "search.noQuery": (),
    "indexer.notConfigured": (),
    "indexer.disabled": (),
    "indexer.requestFailed": ("detail",),
    "indexer.unknownSite": ("site",),
    "downloader.notConfigured": (),
    "downloader.disabled": (),
    "downloader.unsupported": ("type",),
    "indexer.unsupported": ("type",),
    "push.noSource": (),
    "push.unsupportedURL": (),
    "push.alreadyDownloading": ("status",),
    "qb.loginFailed": ("status", "detail"),
    "qb.noCookie": (),
    "qb.addFailed": ("status", "detail"),
    "qb.actionFailed": ("status", "detail"),
    # The download ledger's own actions (pause, resume, remove).
    "downloads.actionMissing": (),
    "downloads.actionUnconfigured": ("provider",),
    "downloads.actionUntracked": (),
    "downloads.actionImporting": (),
    "main.unknownMode": ("mode",),
    # Connection test: Jackett.
    "jackett.missing": (),
    "jackett.reachable": ("host",),
    "jackett.reachableTitled": ("host", "title"),
    "jackett.errorResponse": ("description",),
    "jackett.keyRejected": ("status",),
    "jackett.keyRejectedHint": (),
    "jackett.notTorznab": (),
    # Connection test: a generic Torznab endpoint.
    "torznab.missing": (),
    "torznab.reachable": ("host",),
    "torznab.reachableTitled": ("host", "title"),
    "torznab.errorResponse": ("description",),
    "torznab.keyRejected": ("status",),
    "torznab.keyRejectedHint": (),
    "torznab.notTorznab": (),
    # Connection test: Prowlarr.
    "prowlarr.missing": (),
    "prowlarr.reachable": ("host", "version"),
    "prowlarr.errorResponse": ("description",),
    "prowlarr.keyRejected": ("status",),
    "prowlarr.keyRejectedHint": (),
    # Connection test: the downloader.
    "downloader.missing": (),
    "qb.loginRefused": ("status",),
    "qb.loginRefusedHint": (),
    "qb.checkCredentials": (),
    "qb.noCookieHint": (),
    "qb.sessionRejected": ("status",),
    "qb.sessionRejectedHint": (),
    "qb.ready": ("host", "version"),
    # Whisparr (v3) integration.
    "whisparr.missing": (),
    "whisparr.notConfigured": (),
    "whisparr.disabled": (),
    "whisparr.keyRejected": ("status",),
    "whisparr.keyRejectedHint": (),
    "whisparr.httpError": ("status", "detail"),
    "whisparr.badResponse": ("status",),
    "whisparr.versionUnsupported": ("version",),
    "whisparr.versionUnsupportedHint": (),
    "whisparr.noProfile": (),
    "whisparr.profileUnknown": ("id",),
    "whisparr.noRootFolder": (),
    "whisparr.rootFolderUnknown": ("path",),
    "whisparr.mappingMissing": (),
    "whisparr.mappingMissingPath": ("path",),
    "whisparr.mappingNotLibrary": ("path",),
    "whisparr.ready": ("host", "version"),
    "whisparr.sceneMissing": (),
    "whisparr.notStashdb": (),
    "whisparr.movieMissing": (),
    "whisparr.relinkMissing": (),
    "whisparr.rowMissing": (),
    "whisparr.actionUnknown": ("action",),
    # Connection test: Transmission.
    "transmission.missing": (),
    "transmission.ready": ("host", "version"),
    "transmission.authFailed": ("status",),
    "transmission.authFailedHint": (),
    "transmission.addFailed": ("status", "detail"),
    "transmission.fetchFailed": ("detail",),
    "transmission.errorResponse": ("description",),
    # Shared.
    "common.unreachable": ("host",),
    "common.httpStatus": ("status",),
}


def build(code, params):
    """The wire object for `code`, after checking the parameters."""
    expected = PARAMS.get(code)
    if expected is None:
        raise KeyError("unknown message code: {}".format(code))
    given = tuple(params)
    if set(given) != set(expected):
        raise ValueError(
            "{} expects {}, got {}".format(code, sorted(expected), sorted(given))
        )
    payload = {"code": code}
    if params:
        payload["params"] = dict(params)
    return payload


def message(code, **params):
    """A message object for a diagnostics item."""
    return build(code, params)
