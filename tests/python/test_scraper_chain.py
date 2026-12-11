"""The settings page's read of the scraper chain."""

import json
import os
import tempfile
import unittest
from unittest import mock

from backend.ops import scrapers as op
from backend.store import db, schema

RULES = [
    {
        "id": "r18",
        "name": "R18.dev",
        "order": 10,
        "probe": {
            "frontend": {
                "media": ["shots"],
                "url": "https://pics.dmm.co.jp/digital/video/x/xjp-1.jpg",
            }
        },
        "shots": {"cache": "auto", "hosts": ["pics.dmm.co.jp"]},
        "trailer": {"hosts": ["dmm.co.jp"]},
    },
    {
        "id": "data18",
        "name": "DATA18",
        "order": 20,
        # data18 has no browser check: its CDN wants a Referer the page cannot
        # send, so the gallery is always cached by the backend.
        "probe": {"backend": {"request": "photos"}},
        "shots": {"cache": "always", "hosts": ["dt18.com"]},
        "trailer": {"hosts": ["dt18.com"]},
    },
]


def install_rules(plugin_dir, rules=None):
    root = os.path.join(plugin_dir, "assets", "scrapers")
    os.makedirs(root, exist_ok=True)
    for rule in rules or RULES:
        with open(os.path.join(root, rule["id"] + ".json"), "w") as handle:
            json.dump(rule, handle)


class ScraperChainTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        install_rules(self.dir)
        from backend.services import scrapers

        scrapers.set_config({})
        self.conn = db.connect(db.db_path(self.dir))
        self.addCleanup(self.conn.close)
        schema.ensure_schema(self.conn)
        with self.conn:
            self.conn.execute(
                "INSERT INTO scenes(endpoint, box_scene_id, shots_json,"
                " trailer_url) VALUES(?, ?, ?, ?)",
                (
                    "e",
                    "s1",
                    json.dumps(
                        [
                            "https://pics.dmm.co.jp/a.jpg",
                            "https://cvs.dt18.com/img/1.jpg",
                        ]
                    ),
                    "https://cc3001.dmm.co.jp/p.mp4",
                ),
            )

    def test_the_chain_is_ordered_and_the_probe_comes_from_the_rule(self):
        rules = op.list_rules(self.conn, {}, self.dir)["rules"]
        self.assertEqual([rule["id"] for rule in rules], ["r18", "data18"])
        self.assertTrue(rules[0]["enabled"])
        self.assertTrue(rules[1]["enabled"])
        # The rule file declares the browser probe; the scene row stored in
        # setUp names another still on the same host and must not win.
        self.assertEqual(
            rules[0]["shots"],
            {
                "cache": "auto",
                "hosts": ["pics.dmm.co.jp"],
                "sample": "https://pics.dmm.co.jp/digital/video/x/xjp-1.jpg",
            },
        )
        # Only shots carry a policy and a sample; a trailer is always cached
        # by the backend, so the chain lists its download hosts only.
        self.assertEqual(
            rules[0]["trailer"],
            {"hosts": ["dmm.co.jp"]},
        )
        self.assertEqual(
            rules[1]["shots"],
            {"cache": "always", "hosts": ["dt18.com"], "sample": ""},
        )
        self.assertEqual(rules[1]["trailer"], {"hosts": ["dt18.com"]})

    def test_the_backend_check_reaches_each_declared_host(self):
        def answer(url, **_kwargs):
            return (200 if "pics" in url else 0), "", {}

        with mock.patch.object(op.net, "request", side_effect=answer) as request:
            result = op.check_rules(self.conn, {}, self.dir)["hosts"]

        self.assertEqual(
            result["pics.dmm.co.jp"], {"ok": True, "status": 200}
        )
        # A stored still on the host (the scene row above) wins over the bare
        # root; `dmm.co.jp` is a suffix of the DMM image host, so it uses the
        # same file.
        self.assertEqual(result["dmm.co.jp"]["ok"], True)
        self.assertEqual(result["dt18.com"]["ok"], False)
        urls = sorted(call.args[0] for call in request.call_args_list)
        self.assertEqual(
            urls,
            [
                "https://cvs.dt18.com/img/1.jpg",
                "https://pics.dmm.co.jp/a.jpg",
                "https://pics.dmm.co.jp/a.jpg",
            ],
        )
        # HEAD: the check must not download a page.
        self.assertTrue(
            all(
                call.kwargs["method"] == "HEAD"
                for call in request.call_args_list
            )
        )

    def test_a_declared_probe_url_replaces_an_unreliable_root(self):
        # A fresh install has no stored file to probe; a rule's browser probe
        # URL is a real endpoint on its host, while the bare root may not be.
        install_rules(
            self.dir,
            [
                {
                    "id": "declared",
                    "order": 90,
                    "probe": {
                        "frontend": {"url": "https://img.declared.test/a.jpg"}
                    },
                    "shots": {"cache": "auto", "hosts": ["declared.test"]},
                }
            ],
        )

        def answer(url, **_kwargs):
            return (200 if "img.declared.test" in url else 0), "", {}

        with mock.patch.object(
            op.net, "request", side_effect=answer
        ) as request:
            result = op.check_rules(
                self.conn, {"hosts": ["declared.test"]}, self.dir
            )["hosts"]

        self.assertEqual(result["declared.test"], {"ok": True, "status": 200})
        self.assertEqual(
            request.call_args.args[0], "https://img.declared.test/a.jpg"
        )

    def test_a_failed_connection_reports_why(self):
        # net.request keeps the exception text in the body when the connection
        # never happened; the settings page shows it as the badge's tooltip.
        def answer(url, **_kwargs):
            if "pics" in url:
                return 0, "<urlopen error [Errno -2] Name or service not known>", {}
            return 0, "x" * 500, {}

        with mock.patch.object(op.net, "request", side_effect=answer):
            result = op.check_rules(self.conn, {}, self.dir)["hosts"]

        self.assertEqual(result["pics.dmm.co.jp"]["ok"], False)
        self.assertEqual(
            result["pics.dmm.co.jp"]["detail"],
            "<urlopen error [Errno -2] Name or service not known>",
        )
        # A long exception is clamped: the tooltip has room for a cause, not
        # for a whole stack. dt18's probe is its own stored still, so it takes
        # the long answer (`dmm.co.jp` shares the DMM image URL above).
        self.assertEqual(len(result["dt18.com"]["detail"]), op.CHECK_DETAIL_MAX)

    def test_the_backend_check_can_be_narrowed_to_missing_hosts(self):
        with mock.patch.object(
            op.net, "request", return_value=(200, "", {})
        ) as request:
            result = op.check_rules(
                self.conn,
                {"hosts": ["pics.dmm.co.jp", "not-declared.test"]},
                self.dir,
            )["hosts"]

        self.assertEqual(list(result), ["pics.dmm.co.jp"])
        self.assertEqual(request.call_count, 1)
        self.assertEqual(
            request.call_args.args[0], "https://pics.dmm.co.jp/a.jpg"
        )

    def test_a_rule_without_a_declared_probe_lists_its_hosts_only(self):
        # A rule file that names no browser probe cannot be checked from the
        # page; its hosts are still listed, and the server check uses a stored
        # file as before.
        without_probe = [
            {key: value for key, value in rule.items() if key != "probe"}
            for rule in RULES
        ]
        install_rules(self.dir, without_probe)

        rules = op.list_rules(self.conn, {}, self.dir)["rules"]
        self.assertEqual(rules[0]["shots"]["sample"], "")
        self.assertEqual(rules[0]["shots"]["hosts"], ["pics.dmm.co.jp"])
        with mock.patch.object(
            op.net, "request", return_value=(200, "", {})
        ) as request:
            op.check_rules(self.conn, {"hosts": ["pics.dmm.co.jp"]}, self.dir)
        self.assertEqual(
            request.call_args.args[0], "https://pics.dmm.co.jp/a.jpg"
        )
