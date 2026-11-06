"""Plugin settings as the backend reads them.

Stash stores every setting as a string (the NUMBER type used to write a literal
`0` when the user cleared the field, which is why an unset timeout has to be
told apart from a real value).
"""


def text(cfg, key, default=""):
    return str(cfg.get(key) or "").strip() or default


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
