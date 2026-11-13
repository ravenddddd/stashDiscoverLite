"""Plugin settings as the backend reads them.

Stash stores every setting as a string (the NUMBER type used to write a literal
`0` when the user cleared the field, which is why an unset timeout has to be
told apart from a real value).
"""


import datetime


def cutoff_date(days):
    """The date `days` ago, as the source's date filter wants it, or None.

    Local time on purpose: the reader's "last 30 days" is their calendar, not
    UTC's.
    """
    try:
        days = int(days)
    except (TypeError, ValueError):
        return None
    if days <= 0:
        return None
    moment = datetime.date.today() - datetime.timedelta(days=days)
    return moment.isoformat()


def text(cfg, key, default=""):
    return str(cfg.get(key) or "").strip() or default


def flag(cfg, key, default=False):
    """A BOOLEAN setting, however it was stored.

    Stash hands the map back with strings and booleans mixed (an older UI wrote
    `"true"`); an absent key or an empty value means "never set", which is the
    caller's default.
    """
    if key not in cfg:
        return default
    value = cfg.get(key)
    if isinstance(value, bool):
        return value
    raw = str(value or "").strip().lower()
    if not raw:
        return default
    return raw in ("true", "1", "yes", "on")


def indexer_type(cfg):
    """The configured provider; the default is Jackett."""
    return text(cfg, "indexerType", "jackett").lower()


# One pair per provider, so both stay configured while the type switches.
INDEXER_KEYS = {
    "jackett": ("jackettUrl", "jackettApiKey"),
    "prowlarr": ("prowlarrUrl", "prowlarrApiKey"),
}


def indexer_keys(cfg):
    """The (url, key) names of the configured provider."""
    return INDEXER_KEYS.get(indexer_type(cfg), INDEXER_KEYS["jackett"])


def indexer_url(cfg):
    return text(cfg, indexer_keys(cfg)[0])


def indexer_key(cfg):
    return text(cfg, indexer_keys(cfg)[1])


def indexer_enabled(cfg):
    """The indexer switch.

    Unset means "on if it was configured": an existing setup keeps working
    without a migration, and a fresh install reads as off. Jackett always
    needs its API key; Prowlarr may leave it empty when its authentication is
    disabled for local addresses.
    """
    configured = bool(indexer_url(cfg)) and (
        indexer_type(cfg) != "jackett" or bool(indexer_key(cfg))
    )
    return flag(cfg, "indexerEnabled", configured)


def indexer_timeout(cfg):
    """The search timeout, in seconds."""
    return int_setting(cfg, "indexerTimeout", 120, 10, 600)


def downloader_type(cfg):
    """The configured downloader; the default is qBittorrent."""
    return text(cfg, "downloaderType", "qbittorrent").lower()


# One trio per provider, so both stay configured while the type switches.
DOWNLOADER_KEYS = {
    "qbittorrent": (
        "qbittorrentUrl",
        "qbittorrentUsername",
        "qbittorrentPassword",
    ),
    "transmission": (
        "transmissionUrl",
        "transmissionUsername",
        "transmissionPassword",
    ),
}


def downloader_keys(cfg):
    """The (url, username, password) names of the configured provider."""
    return DOWNLOADER_KEYS.get(
        downloader_type(cfg), DOWNLOADER_KEYS["qbittorrent"]
    )


def downloader_url(cfg):
    return text(cfg, downloader_keys(cfg)[0])


def downloader_username(cfg):
    return text(cfg, downloader_keys(cfg)[1])


def downloader_password(cfg):
    return text(cfg, downloader_keys(cfg)[2])


def downloader_enabled(cfg):
    """The downloader switch, with the same "configured means on" default."""
    return flag(cfg, "downloaderEnabled", bool(downloader_url(cfg)))


# One path-mapping pair per provider: the downloader's own path prefix, and
# what Stash sees for the same folder. The two containers often differ.
IMPORT_KEYS = {
    "qbittorrent": ("qbittorrentImportFrom", "qbittorrentImportTo"),
    "transmission": ("transmissionImportFrom", "transmissionImportTo"),
}


def import_metadata(cfg):
    """Whether the import fills the scene's empty fields from the box row."""
    return flag(cfg, "importMetadata", True)


def import_create_missing(cfg):
    """Whether a box performer/studio/tag missing from the library is created.

    Off by default: the import only links what the library already has, so a
    typo in the box data never creates a duplicate entity.
    """
    return flag(cfg, "importCreateMissing", False)


def import_generate(cfg):
    """Whether the import runs Stash's generate task for the new scene."""
    return flag(cfg, "importGenerate", False)


def import_path_mapping(cfg, provider):
    """The `(from, to)` prefixes for one downloader, or empty ones.

    Read by the provider a ledger row names, not the currently selected one:
    a row pushed through Transmission keeps working after the default
    switches to qBittorrent.
    """
    keys = IMPORT_KEYS.get(str(provider or "").strip().lower())
    if not keys:
        return ("", "")
    cfg = cfg or {}
    return (text(cfg, keys[0]), text(cfg, keys[1]))


def auto_import(cfg):
    """Whether a finished download is imported without the reader pressing it.

    Off unless the reader turns it on: the import writes to the library.
    """
    return flag(cfg, "autoImport", False)


def int_setting(cfg, key, default, lo, hi):
    try:
        value = int(str(cfg.get(key) or "").strip())
    except (TypeError, ValueError):
        return default
    # 0 is the "unset" dirty value an old NUMBER setting left behind (it is a
    # STRING now and migrated in the frontend). A zero-second timeout can only
    # fail, so treat it as the default rather than clamping to the lower bound.
    if value <= 0:
        return default
    return max(lo, min(hi, value))
