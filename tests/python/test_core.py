"""The process boundary, the argument envelopes and the URL redaction."""

import io
import json
import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.core import protocol  # noqa: E402
from backend.core.urls import redact_source  # noqa: E402


def args(**values):
    return protocol.PluginInput({"args": values})


class EnvelopeTest(unittest.TestCase):
    def test_every_envelope_kind_reads_as_its_value(self):
        # Stash's PluginValueInput wraps each value; all six kinds are read.
        ctx = args(
            text={"str": "x"},
            number={"i": 2},
            flag={"b": True},
            ratio={"f": 1.5},
            object={"o": [{"key": "a", "value": {"str": "b"}}]},
            list={"a": [{"str": "x"}, {"i": 3}]},
        )
        self.assertEqual(ctx.arg("text"), "x")
        self.assertEqual(ctx.arg("number"), 2)
        self.assertIs(ctx.arg("flag"), True)
        self.assertEqual(ctx.arg("ratio"), 1.5)
        self.assertEqual(ctx.arg("object"), {"a": "b"})
        self.assertEqual(ctx.arg("list"), ["x", 3])

    def test_plain_values_stay_plain(self):
        payload = {"limit": 5, "offset": 0}
        ctx = args(scope="entity:x", payload=payload, nothing=None)
        self.assertEqual(ctx.arg("scope"), "entity:x")
        self.assertEqual(ctx.raw_arg("payload"), payload)
        # A null argument counts as absent, so the caller's default answers.
        self.assertEqual(ctx.arg("nothing"), "")
        self.assertIsNone(ctx.raw_arg("nothing"))

    def test_a_string_is_repaired_once_at_the_reader(self):
        # A lone surrogate from a code-page decode cannot be encoded as UTF-8;
        # the argument reader replaces it, so no call site has to.
        ctx = args(scope="a\udc80b", wrapped={"str": "c\udc80d"})
        for key in ("scope", "wrapped"):
            value = ctx.arg(key)
            value.encode("utf-8")  # would raise before the repair
            self.assertNotIn("\udc80", value)

    def test_an_object_envelope_becomes_the_payload_mapping(self):
        ctx = args(payload={"o": [{"key": "limit", "value": {"i": 5}}]})
        self.assertEqual(ctx.raw_arg("payload"), {"limit": 5})

    def test_the_mode_is_read_like_every_other_argument(self):
        self.assertEqual(args(mode={"str": "store"}).mode, "store")
        self.assertEqual(args(mode=None).mode, "")

    def test_a_null_argument_counts_as_absent(self):
        ctx = args(scope=None, payload=None)
        self.assertEqual(ctx.arg("scope", "fallback"), "fallback")
        self.assertEqual(ctx.raw_arg("payload", {}), {})
        self.assertIsNone(ctx.raw_arg("payload"))


class ReadFragmentTest(unittest.TestCase):
    def test_inline_json(self):
        fragment = protocol.read_fragment(["prog", '{"args": {"mode": "store"}}'])
        self.assertEqual(fragment, {"args": {"mode": "store"}})

    def test_a_file_is_read_then_removed(self):
        with tempfile.TemporaryDirectory() as folder:
            path = pathlib.Path(folder) / "fragment.json"
            path.write_text('{"args": {}}', encoding="utf-8")
            fragment = protocol.read_fragment(["prog", str(path)])
            self.assertEqual(fragment, {"args": {}})
            self.assertFalse(path.exists())

    def test_a_file_is_read_whatever_its_suffix(self):
        # Stash's temporary file name is not the interface; its existence is.
        with tempfile.TemporaryDirectory() as folder:
            path = pathlib.Path(folder) / "fragment.tmp"
            path.write_text('{"args": {}}', encoding="utf-8")
            fragment = protocol.read_fragment(["prog", str(path)])
            self.assertEqual(fragment, {"args": {}})
            self.assertFalse(path.exists())

    def test_stdin_when_no_argument_names_one(self):
        with mock.patch("sys.stdin", io.StringIO('{"args": {"a": 1}}')):
            fragment = protocol.read_fragment(["prog"])
        self.assertEqual(fragment, {"args": {"a": 1}})


class RedactSourceTest(unittest.TestCase):
    def test_a_secret_query_parameter_is_removed(self):
        self.assertEqual(
            redact_source("https://host/x?apikey=k&a=1"),
            "https://host/x?a=1",
        )

    def test_userinfo_is_a_credential_too(self):
        self.assertEqual(
            redact_source("http://user:pass@host/x?apikey=k"), "http://host/x"
        )
        self.assertEqual(
            redact_source("http://user:pass@host/x"), "http://host/x"
        )
        # IPv6 hosts keep their brackets, and the port survives.
        self.assertEqual(
            redact_source("http://user:pass@[::1]:8080/x?apikey=k"),
            "http://[::1]:8080/x",
        )

    def test_nothing_to_redact_returns_the_original_text(self):
        magnet = "magnet:?xt=urn:btih:abc"
        self.assertEqual(redact_source(magnet), magnet)
        self.assertEqual(
            redact_source("https://host/x?a=1"), "https://host/x?a=1"
        )
        self.assertEqual(redact_source(json.dumps("not a url")), '"not a url"')
