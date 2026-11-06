"""Errors that already carry the text the user should see.

A handler raises `PluginError` and `backend.main` turns it into the single
`{"error": ...}` line. Raising rather than printing means a handler cannot
accidentally write a second line to stdout, and the error code is visible to
tests without matching a translated string.
"""


class PluginError(Exception):
    def __init__(self, zh_text, en_text=None, code="error"):
        super().__init__(en_text if en_text is not None else zh_text)
        self.zh_text = zh_text
        self.en_text = en_text if en_text is not None else zh_text
        self.code = code

    def message(self, zh=True):
        return self.zh_text if zh else self.en_text
