"""The rule engine: matching, extraction, order, steps and the probes."""

import json
import os
import tempfile
import unittest
from unittest import mock

from backend.services import scrapers

R18 = {
    "id": "r18",
    "name": "r18.dev",
    "order": 10,
    "match": [r"r18\.(?:dev|test)/.*(?:id|combined)=(?P<id>[A-Za-z0-9_-]+)"],
    "requests": {
        "json": {
            "url": "https://r18.test/combined={id}/json",
            "transport": "http",
        }
    },
    "shots": {
        "from": "json",
        "extract": {"json": "gallery[*].image_full"},
        "post": {"unique": True, "limit": 30},
        "cache": "auto",
    },
    "trailer": {
        "from": "json",
        "extract": {"json": "sample_url"},
        "hosts": ["dmm.test"],
        "headers": {"Referer": "https://dmm.test/"},
    },
}

DATA18 = {
    "id": "data18",
    "name": "data18.com",
    "order": 20,
    "match": [r"data18\.(?:com|test)/scenes/(?P<site>\d)(?P<scene>\d{2,})"],
    "session": {
        "headers": {"User-Agent": "test-agent"},
        "cookies": [
            {
                "url": "https://data18.test",
                "domain": ".data18.test",
                "path": "/",
                "name": "data_user_captcha",
                "value": "1",
            }
        ],
    },
    "requests": {
        "photos": {
            "url": "https://data18.test/photos?s={site}&id={scene}",
            "headers": {"Referer": "https://data18.test/"},
            "session": True,
        },
        "page": {"url": "{url}", "session": True},
    },
    "shots": {
        "from": "photos",
        "extract": {
            "html_regex": (
                r'https://(?:cvs\.dt18\.test/img/[^"\' <>]+/th8/'
                r'|imb\.dt18\.test/[^"\' <>]+/th8_2/)[^"\' <>]+\.jpg'
            )
        },
        "post": {
            "replace": [
                {"regex": r"/th8/(\d+)\.jpg", "with": r"/$1.jpg"},
                {"regex": r"/th8_2/(\d+)\.jpg", "with": r"/t$1.jpg"},
            ],
            "unique": True,
        },
        "hosts": ["dt18.test"],
        "headers": {"Referer": "https://data18.test/"},
        "cache": "always",
    },
    "trailer": {
        "steps": [
            {
                "from": "page",
                "extract": {"html_regex": r'\$\(\"#sinit\"\)\.load\("([^"]+)"\)'},
                "as": "loadPath",
            },
            {
                "request": {
                    "url": "https://data18.test{loadPath}",
                    "headers": {"Referer": "{url}"},
                    "session": True,
                    "cookies": {"last_media": "scene-0"},
                },
                "extract": {"html_regex": r"var videoURL = '([^']+\.mp4[^']*)'"},
            },
        ],
        "hosts": ["dt18.test"],
        "headers": {"Referer": "https://data18.test/"},
        "fallback": {
            "capture": {
                "gallery": [
                    {
                        "from": "page",
                        "regex": r"data18\.com/g/scenes/\d+/(\d+)",
                    },
                    {
                        "from": "shots",
                        "regex": r"imb\.dt18\.com/\d+/(\d+)/\d+/",
                    },
                ],
                "shard": {
                    "from": "shots",
                    "regex": (
                        r"(?:cvs\.dt18\.com/img/\d+/|imb\.dt18\.com/)"
                        r"([^/]+)/\d+/\d+/"
                    ),
                },
            },
            "url": (
                "https://cvs.dt18.com/scenes/"
                "{site}/{shard}/{gallery}/{scene}.mp4"
            ),
            "headers": {"Referer": "https://www.data18.com/"},
            "method": "HEAD",
        },
    },
}

DMM = {
    "id": "dmm",
    "name": "DMM",
    "order": 30,
    "match": [r"dmm\.(?:co\.jp|test)/.*cid=(?P<id>[A-Za-z0-9_-]+)"],
    "requests": {
        "json": {"url": "https://r18.test/combined={id}/json", "transport": "http"}
    },
    "trailer": {
        "from": "json",
        "extract": {"json": "sample_url"},
        "hosts": ["dmm.test"],
        "headers": {"Referer": "https://dmm.test/"},
    },
}


KINK = {
    "id": "kink",
    "name": "Kink.com",
    "order": 30,
    "match": [r"kink\.test/shoot/(?P<id>\d+)"],
    "session": {
        "cookies": [
            {
                "url": "https://www.kink.test",
                "domain": "www.kink.test",
                "path": "/",
                "name": "age_gate_accepted",
                "value": "1",
            }
        ]
    },
    "requests": {"page": {"url": "{url}", "session": True}},
    "probe": {"backend": {"request": "page"}},
    "shots": {
        "from": "page",
        "extract": {
            "html_regex": (
                r"https://cdnp\.kink\.test/(?:v2/imagedb/shoots/\d+/"
                r"public/galleryimage/|imagedb/\d+/galleryImage/)"
                r"[^\"&<> ]+_full\.png"
            )
        },
        "post": {"unique": True, "limit": 30},
        "hosts": ["cdnp.kink.test"],
        "cache": "auto",
    },
    "trailer": {
        "from": "page",
        "extract": {
            "html_regex": r'"contentUrl":"(https://[^"]+\.mp4)"'
        },
        "post": {
            "replace": [
                {
                    "regex": (
                        r"^(https://cdnp\.kink\.test/v2/imagedb/shoots/"
                        r"\d+/public/trailer/\d+_trailer)_high\.mp4$"
                    ),
                    "with": r"$1_low.mp4",
                },
            ],
            "unique": True,
            "limit": 1,
        },
        "hosts": ["kink.test"],
    },
}


ONEPONDO = {
    "id": "1pondo",
    "name": "1Pondo",
    "order": 40,
    "match": [r"1pondo\.test/movies/(?P<id>\d{6}_\d{3})"],
    "requests": {
        "json": {
            "url": "https://en.1pondo.test/detail/{id}.json",
            "transport": "http",
        }
    },
    "probe": {"backend": {"request": "json"}},
    "shots": {
        "from": "json",
        "extract": {"json": "ThumbHigh"},
        "hosts": ["1pondo.test"],
        "cache": "auto",
    },
    "trailer": {
        "steps": [
            {
                "from": "json",
                "extract": {
                    "html_regex": (
                        r"(?s).*(https://smovie\.1pondo\.test/sample/movies/"
                        r"[0-9_]+/(?:1080p|720p)\.mp4)"
                    )
                },
            }
        ],
        "hosts": ["1pondo.test"],
    },
}


MGSTAGE = {
    "id": "mgstage",
    "name": "MGStage",
    "order": 50,
    "match": [
        r"mgstage\.test/product/(?:product_detail/)?"
        r"(?P<code>[A-Za-z0-9][A-Za-z0-9-]*)"
    ],
    "requests": {"page": {"url": "{url}", "session": True}},
    "probe": {"backend": {"request": "page"}},
    "shots": {
        "from": "page",
        "extract": {
            "html_regex": (
                r'https://image\.mgstage\.test/images/[^" <>]+/'
                r"cap_e_\d+_[^\" <>]+\.jpg"
            )
        },
        "post": {"unique": True, "limit": 30},
        "hosts": ["mgstage.test"],
        "cache": "auto",
    },
    "trailer": {
        "steps": [
            {
                "request": "page",
                "extract": {
                    "html_regex": (
                        r"pid=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}"
                        r"-[0-9a-f]{4}-[0-9a-f]{12})&type=ppv&sample=true"
                    )
                },
                "as": "pid",
            },
            {
                "request": {
                    "url": (
                        "https://www.mgstage.test/sampleRespons.php"
                        "?pid={pid}"
                    ),
                    "headers": {
                        "Referer": (
                            "https://www.mgstage.test/sampleplayer.php"
                            "?pid={pid}"
                        )
                    },
                    "ajax": True,
                    "session": True,
                },
                "extract": {"json": "url"},
                "post": {
                    "replace": [
                        {"regex": r"^http://dl", "with": "http://chdl"},
                        {"regex": r"\.ism/request.*$", "with": ".mp4"},
                    ]
                },
            },
        ],
        "hosts": ["mgstage.test"],
    },
}


class ScraperTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        scrapers.set_config({})

    def tearDown(self):
        scrapers.set_config({})

    def install(self, *rules):
        root = os.path.join(self.dir, "assets", "scrapers")
        os.makedirs(root, exist_ok=True)
        for rule in rules:
            with open(os.path.join(root, rule["id"] + ".json"), "w") as handle:
                json.dump(rule, handle)

    def test_r18_answers_shots_and_the_preview_in_one_request(self):
        self.install(R18)
        body = json.dumps(
            {
                "gallery": [
                    {"image_full": "https://pics.dmm.test/1.jpg"},
                    {"image_full": "https://pics.dmm.test/1.jpg"},
                    {"image_full": "https://pics.dmm.test/2.jpg"},
                ],
                "sample_url": "https://dmm.test/preview.mp4",
            }
        )
        with mock.patch.object(
            scrapers.net, "request", return_value=(200, body, {})
        ) as request:
            shots, trailer, cache, source, matched = scrapers.find(
                self.dir, [{"url": "https://r18.test/id=ipx00123/"}]
            )

        self.assertEqual(
            shots, ["https://pics.dmm.test/1.jpg", "https://pics.dmm.test/2.jpg"]
        )
        self.assertEqual(trailer, "https://dmm.test/preview.mp4")
        self.assertEqual(cache, "auto")
        self.assertEqual(source, "r18")
        self.assertTrue(matched)
        # One request answers both media.
        self.assertEqual(request.call_count, 1)

    def test_html_shots_are_extracted_and_rewritten(self):
        self.install(DATA18)
        body = (
            '<img src="https://cvs.dt18.test/img/3/6/137737/th8/01.jpg">'
            '<img src="https://imb.dt18.test/338/3018/398922/th8_2/01.jpg">'
        )
        with mock.patch.object(
            scrapers, "_session_request", return_value=body
        ):
            shots, _trailer, cache, _source, _matched = scrapers.find(
                self.dir, [{"url": "https://data18.test/scenes/1398922-x"}]
            )

        self.assertEqual(
            shots,
            [
                "https://cvs.dt18.test/img/3/6/137737/01.jpg",
                "https://imb.dt18.test/338/3018/398922/t01.jpg",
            ],
        )
        self.assertEqual(cache, "always")

    def test_one_pondo_reads_the_still_and_the_720p_sample(self):
        self.install(ONEPONDO)
        body = json.dumps(
            {
                "ThumbHigh": (
                    "https://www.1pondo.test/moviepages/111426_001/"
                    "images/str.jpg"
                ),
                "SampleFiles": [
                    {
                        "FileName": "240p.mp4",
                        "URL": "https://smovie.1pondo.test/sample/movies/"
                        "111426_001/240p.mp4",
                    },
                    {
                        "FileName": "720p.mp4",
                        "URL": "https://smovie.1pondo.test/sample/movies/"
                        "111426_001/720p.mp4",
                    },
                    {
                        "FileName": "1080p.mp4",
                        "URL": "https://smovie.1pondo.test/sample/movies/"
                        "111426_001/1080p.mp4",
                    },
                ],
            }
        )
        with mock.patch.object(
            scrapers.net, "request", return_value=(200, body, {})
        ) as request:
            shots, trailer, cache, source, matched = scrapers.find(
                self.dir, [{"url": "https://www.1pondo.test/movies/111426_001/"}]
            )

        self.assertEqual(
            shots,
            [
                "https://www.1pondo.test/moviepages/111426_001/images/str.jpg"
            ],
        )
        self.assertEqual(
            trailer,
            "https://smovie.1pondo.test/sample/movies/111426_001/1080p.mp4",
        )
        self.assertEqual(cache, "auto")
        self.assertEqual(source, "1pondo")
        self.assertTrue(matched)
        # The probe and both media reads share one request.
        self.assertEqual(request.call_count, 1)

    def test_mgstage_reads_the_gallery_and_rewrites_the_sample(self):
        self.install(MGSTAGE)
        page = (
            '<img src="https://image.mgstage.test/images/kurofune/326fct/'
            '232/cap_e_0_326fct-232.jpg">'
            '<img src="https://image.mgstage.test/images/kurofune/326fct/'
            '232/cap_e_1_326fct-232.jpg">'
            '<a href="/affiliate_exp/x.php?sku=326FCT-232&pid='
            "71eb78d3-5434-4103-a657-9a9e2a01bf0d&type=ppv&sample=true\">"
            "share</a>"
        )
        sample = json.dumps(
            {
                "url": (
                    "https://sample.mgstage.test/sample/kurofune/326fct/232/"
                    "326fct-232_1.ism/request?uid=1&amp;pid=71eb78d3"
                )
            }
        )

        def router(url, **_kwargs):
            if "sampleRespons.php" in url:
                return 200, sample, {}
            return 200, page, {}

        with mock.patch.object(
            scrapers.net, "request", side_effect=router
        ) as request:
            shots, trailer, cache, source, matched = scrapers.find(
                self.dir,
                [
                    {
                        "url": (
                            "https://www.mgstage.test/product/"
                            "product_detail/326FCT-232/"
                        )
                    }
                ],
            )

        self.assertEqual(
            shots,
            [
                "https://image.mgstage.test/images/kurofune/326fct/"
                "232/cap_e_0_326fct-232.jpg",
                "https://image.mgstage.test/images/kurofune/326fct/"
                "232/cap_e_1_326fct-232.jpg",
            ],
        )
        self.assertEqual(
            trailer,
            "https://sample.mgstage.test/sample/kurofune/326fct/232/"
            "326fct-232_1.mp4",
        )
        self.assertEqual(cache, "auto")
        self.assertEqual(source, "mgstage")
        self.assertTrue(matched)
        # The probe, the shots and the first trailer step share the page.
        self.assertEqual(request.call_count, 2)

    def test_the_data18_fallback_rebuilds_the_mp4(self):
        ctx = {
            "url": "https://data18.test/scenes/1398922-x",
            "site": "1",
            "scene": "398922",
            "_shots": ["https://imb.dt18.com/338/12345/398922/t01.jpg"],
            "_requests": {
                "data18:page": (
                    '<a href="https://www.data18.com/g/scenes/1398922/12345">'
                    "gallery</a>"
                )
            },
        }
        with mock.patch.object(
            scrapers.net, "request", return_value=(200, "", {})
        ) as request:
            url = scrapers._fallback(DATA18, DATA18["trailer"], ctx)
        self.assertEqual(
            url, "https://cvs.dt18.com/scenes/1/338/12345/398922.mp4"
        )
        request.assert_called_once()
        self.assertEqual(request.call_args.kwargs["method"], "HEAD")

    def test_the_data18_fallback_takes_the_gallery_from_the_stills(self):
        ctx = {
            "url": "https://data18.test/scenes/1398685-x",
            "site": "1",
            "scene": "398685",
            "_shots": ["https://imb.dt18.com/344/3009/398685/t01.jpg"],
            "_requests": {"data18:page": "<html>no gallery link</html>"},
        }
        with mock.patch.object(
            scrapers.net, "request", return_value=(200, "", {})
        ):
            url = scrapers._fallback(DATA18, DATA18["trailer"], ctx)
        self.assertEqual(
            url, "https://cvs.dt18.com/scenes/1/344/3009/398685.mp4"
        )

    def test_the_data18_fallback_skips_an_incomplete_path(self):
        ctx = {
            "url": "https://data18.test/scenes/1398922-x",
            "site": "1",
            "scene": "398922",
            "_shots": ["https://example.test/no-shard.jpg"],
            "_requests": {"data18:page": "<html>no gallery link</html>"},
        }
        with mock.patch.object(scrapers.net, "request") as request:
            self.assertEqual(
                scrapers._fallback(DATA18, DATA18["trailer"], ctx), ""
            )
        request.assert_not_called()

    def test_the_data18_trailer_walks_two_steps(self):
        self.install(DATA18)
        page = '<script>$("#sinit").load("/frame/1")</script>'
        frame = "var videoURL = 'https://cvs.dt18.test/scenes/1/399097.mp4'"
        with mock.patch.object(
            scrapers, "_session_request", side_effect=[page, frame]
        ) as fetch:
            trailer = scrapers.trailer_only(
                self.dir, [{"url": "https://data18.test/scenes/1399097-y"}]
            )

        self.assertEqual(
            trailer, "https://cvs.dt18.test/scenes/1/399097.mp4"
        )
        self.assertEqual(fetch.call_count, 2)
        self.assertIn("/frame/1", fetch.call_args_list[1][0][1])
        # The frame asks for the real video with the stale media cookie.
        self.assertEqual(
            fetch.call_args_list[1][0][4], {"last_media": "scene-0"}
        )

    def test_a_dmm_only_scene_yields_a_trailer_and_no_shots(self):
        self.install(DMM)
        body = json.dumps({"sample_url": "https://dmm.test/p.mp4"})
        with mock.patch.object(
            scrapers.net, "request", return_value=(200, body, {})
        ):
            shots, trailer, _cache, source, matched = scrapers.find(
                self.dir, [{"url": "https://www.dmm.co.jp/x/=/cid=ipx00123/"}]
            )

        self.assertEqual(shots, [])
        self.assertEqual(trailer, "https://dmm.test/p.mp4")
        self.assertEqual(source, "dmm")
        # Only a shots rule can turn a no-result into "none".
        self.assertFalse(matched)

    def test_matching_rule_names_the_shots_rule_behind_a_link(self):
        self.install(R18, DATA18)
        self.assertEqual(
            scrapers.matching_rule(
                self.dir, [{"url": "https://r18.test/id=ipx00123/"}]
            ),
            ("r18", "r18.dev"),
        )
        self.assertEqual(
            scrapers.matching_rule(
                self.dir, [{"url": "https://unknown.test/x"}]
            ),
            ("", ""),
        )
        # `find` names the matched rule itself, so an empty answer needs no
        # second pass over the rules.
        body = json.dumps({"gallery": [], "sample_url": ""})
        with mock.patch.object(
            scrapers.net, "request", return_value=(200, body, {})
        ):
            shots, _trailer, _cache, _source, matched = scrapers.find(
                self.dir, [{"url": "https://r18.test/id=ipx00123/"}]
            )
        self.assertEqual(shots, [])
        self.assertEqual(matched, "r18.dev")

    def test_the_saved_order_overrides_the_rule_order(self):
        self.install(R18, DATA18)
        scrapers.set_chain({"order": ["data18", "r18"], "disabled": []})
        self.assertEqual(
            [rule["id"] for rule in scrapers.load_rules(self.dir)],
            ["data18", "r18"],
        )
        # Unlisted ids follow the listed ones in their own order.
        scrapers.set_chain({"order": ["data18"]})
        self.assertEqual(
            [rule["id"] for rule in scrapers.load_rules(self.dir)],
            ["data18", "r18"],
        )

    def test_a_disabled_rule_is_neither_loaded_nor_tried(self):
        self.install(R18, DATA18)
        scrapers.set_chain({"disabled": ["r18"]})
        self.assertEqual(
            [rule["id"] for rule in scrapers.load_rules(self.dir)],
            ["data18"],
        )
        self.assertEqual(
            [
                rule["id"]
                for rule in scrapers.load_rules(
                    self.dir, include_disabled=True
                )
            ],
            ["r18", "data18"],
        )
        with mock.patch.object(scrapers.net, "request") as request:
            shots, trailer, _cache, _source, matched = scrapers.find(
                self.dir, [{"url": "https://r18.test/id=ipx00123/"}]
            )
        self.assertEqual((shots, trailer), ([], ""))
        self.assertFalse(matched)
        request.assert_not_called()

    def test_kink_reads_the_gallery_and_the_low_preview(self):
        base = "https://cdnp.kink.test/v2/imagedb/shoots/999/public"
        body = (
            '&quot;fullPath&quot;:&quot;'
            + base
            + '/galleryimage/999_01_full.png&quot;,'
            '&quot;fullPath&quot;:&quot;'
            + base
            + '/galleryimage/999_02_full.png&quot;,'
            '<script type="application/ld+json">{"contentUrl":"'
            + base
            + '/trailer/999_trailer_high.mp4"}</script>'
        )
        self.install(KINK)
        with mock.patch.object(
            scrapers, "_session_request", return_value=body
        ):
            shots, trailer, cache, source, matched = scrapers.find(
                self.dir, [{"url": "https://www.kink.test/shoot/999"}]
            )
        self.assertEqual(
            shots,
            [
                base + "/galleryimage/999_01_full.png",
                base + "/galleryimage/999_02_full.png",
            ],
        )
        self.assertEqual(trailer, base + "/trailer/999_trailer_low.mp4")
        self.assertEqual(cache, "auto")
        self.assertEqual(source, "kink")
        self.assertTrue(matched)

    def test_kink_reads_the_legacy_layout(self):
        # Older shoots use `imagedb/<id>/galleryImage` and publish only the
        # ~100 MB high preview, so the rewrite must not touch it.
        base = "https://cdnp.kink.test/imagedb/999"
        body = (
            '&quot;fullPath&quot;:&quot;'
            + base
            + '/galleryImage/999_imagedb_1_full.png&quot;,'
            '&quot;fullPath&quot;:&quot;'
            + base
            + '/galleryImage/999_imagedb_2_full.png&quot;,'
            '<script type="application/ld+json">{"contentUrl":"'
            + base
            + '/trailer/999_trailer_high.mp4"}</script>'
        )
        self.install(KINK)
        with mock.patch.object(
            scrapers, "_session_request", return_value=body
        ):
            shots, trailer, _cache, source, _matched = scrapers.find(
                self.dir, [{"url": "https://www.kink.test/shoot/999"}]
            )
        self.assertEqual(
            shots,
            [
                base + "/galleryImage/999_imagedb_1_full.png",
                base + "/galleryImage/999_imagedb_2_full.png",
            ],
        )
        self.assertEqual(trailer, base + "/trailer/999_trailer_high.mp4")
        self.assertEqual(source, "kink")

    def test_direct_only_skips_a_rule_that_needs_the_cache(self):
        always = {
            "id": "always",
            "name": "always",
            "order": 10,
            "match": [r"always\.test/scene/(?P<id>\w+)"],
            "shots": {"cache": "always", "from": "json"},
            "requests": {"json": {"url": "https://always.test/{id}"}},
        }
        self.install(always)
        scrapers.set_media({"shotsRoute": "direct"})
        self.assertFalse(
            scrapers.has_shots_source(
                self.dir, [{"url": "https://always.test/scene/abc"}]
            )
        )
        with mock.patch.object(scrapers.net, "request") as request:
            shots, trailer, cache, _source, matched = scrapers.find(
                self.dir, [{"url": "https://always.test/scene/abc"}]
            )
        self.assertEqual((shots, trailer), ([], ""))
        # The rule still answers the question: the fetch reports it as
        # withheld rather than claiming no rule matched.
        self.assertEqual(matched, "always")
        self.assertEqual(cache, "always")
        request.assert_not_called()

    def test_the_media_switch_stops_the_source_lookup(self):
        self.install(R18)
        scrapers.set_media({"mediaScope": "off"})
        self.assertFalse(
            scrapers.has_shots_source(
                self.dir, [{"url": "https://r18.test/id=ipx00123/"}]
            )
        )

    def test_has_shots_source_needs_a_shots_rule(self):
        self.install(R18, DATA18)
        self.assertTrue(
            scrapers.has_shots_source(
                self.dir, [{"url": "https://r18.test/id=ipx00123/"}]
            )
        )
        self.assertTrue(
            scrapers.has_shots_source(
                self.dir, [{"url": "https://data18.test/scenes/1398922-x"}]
            )
        )
        self.assertFalse(
            scrapers.has_shots_source(
                self.dir, [{"url": "https://example.test/x"}]
            )
        )

    def test_the_trailer_policy_is_the_rules_hosts_and_headers(self):
        self.install(R18, DATA18)
        self.assertEqual(
            scrapers.trailer_policy(
                self.dir, "https://cd.dmm.test/preview.mp4"
            ),
            {
                "rule": "r18",
                "headers": {"Referer": "https://dmm.test/"},
            },
        )
        self.assertIsNone(
            scrapers.trailer_policy(self.dir, "https://example.test/x.mp4")
        )

    def test_the_image_policy_is_the_shots_rules_hosts_and_headers(self):
        self.install(R18, DATA18)
        self.assertEqual(
            scrapers.shots_policy(
                self.dir, "https://cvs.dt18.test/img/3/6/1.jpg"
            ),
            {
                "rule": "data18",
                "headers": {"Referer": "https://data18.test/"},
                "cache": "always",
            },
        )
        self.assertIsNone(
            scrapers.shots_policy(self.dir, "https://pics.dmm.test/1.jpg")
        )
        self.assertEqual(
            scrapers.image_headers(
                self.dir, "https://cvs.dt18.test/img/3/6/1.jpg"
            ),
            {"Referer": "https://data18.test/"},
        )
        self.assertEqual(
            scrapers.image_headers(self.dir, "https://pics.dmm.test/1.jpg"), {}
        )

    def test_a_legacy_row_reads_the_cache_policy_from_the_rules(self):
        self.install(R18, DATA18)
        self.assertEqual(
            scrapers.shots_cache_for(
                self.dir, ["https://cvs.dt18.test/img/3/6/1.jpg"]
            ),
            "always",
        )
        self.assertEqual(
            scrapers.shots_cache_for(self.dir, ["https://pics.dmm.test/1.jpg"]),
            "auto",
        )

    def test_a_failed_probe_skips_the_rule(self):
        rule = dict(R18)
        rule["probe"] = {"backend": {"request": "json"}}
        self.install(rule)
        with mock.patch.object(
            scrapers.net, "request", return_value=(500, "no", {})
        ):
            shots, trailer, _cache, _source, matched = scrapers.find(
                self.dir, [{"url": "https://r18.test/id=ipx00123/"}]
            )

        self.assertEqual((shots, trailer), ([], ""))
        self.assertFalse(matched)

    def test_a_manual_link_must_use_the_matching_rules_host(self):
        self.install(R18, DATA18)
        self.assertTrue(
            scrapers.manual_link_allowed(
                self.dir, "https://r18.test/videos/id=ipx00123/"
            )
        )
        self.assertTrue(
            scrapers.manual_link_allowed(
                self.dir, "https://www.data18.test/scenes/1398922-x"
            )
        )
        self.assertFalse(
            scrapers.manual_link_allowed(
                self.dir, "http://127.0.0.1/?r18.test/id=ipx00123"
            )
        )
        self.assertFalse(
            scrapers.manual_link_allowed(
                self.dir, "https://evil-r18.test/id=ipx00123"
            )
        )
        self.assertFalse(
            scrapers.manual_link_allowed(
                self.dir, "ftp://r18.test/id=ipx00123/"
            )
        )

    def test_the_order_decides_the_winner(self):
        self.install(R18, DATA18)
        bodies = {
            "https://r18.test/combined=ipx00123/json": json.dumps(
                {"gallery": [], "sample_url": ""}
            ),
        }

        def fetch(url, **kwargs):
            return 200, bodies.get(url, ""), {}

        with mock.patch.object(
            scrapers.net, "request", side_effect=fetch
        ), mock.patch.object(
            scrapers,
            "_session_request",
            return_value=(
                '<img src="https://cvs.dt18.test/img/3/6/th8/01.jpg">'
            ),
        ):
            shots, _trailer, cache, source, _matched = scrapers.find(
                self.dir,
                [
                    {"url": "https://r18.test/id=ipx00123/"},
                    {"url": "https://data18.test/scenes/1398922-x"},
                ],
            )

        self.assertEqual(shots, ["https://cvs.dt18.test/img/3/6/01.jpg"])
        self.assertEqual(cache, "always")
        self.assertEqual(source, "data18")
