"""Human-facing text, chosen by the language the frontend sends."""


def t(zh, zh_text, en_text):
    return zh_text if zh else en_text


def want_zh(lang):
    """The frontend sends args.lang; a missing lang keeps the old Chinese."""
    return not str(lang or "").strip().lower().startswith("en")
