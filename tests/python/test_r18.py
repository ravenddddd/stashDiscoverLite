"""r18.dev responses: one JSON request answers both kinds of media."""

import json
import unittest
from unittest import mock

from backend.services import r18

DMM_URL = "https://www.dmm.co.jp/digital/videoa/-/detail/=/cid=ipx00123/"
R18_URL = "https://r18.dev/videos/vod/movies/detail/-/id=ipx00123/"
SAMPLE = (
    "https://cc3001.dmm.co.jp/litevideo/freepv/i/ipx/ipx00123/"
    "ipx00123_dmb_w.mp4"
)


class FakeResponse:
    def __init__(self, body):
        self.body = body

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self):
        return self.body.encode("utf-8")


class R18Test(unittest.TestCase):
    def test_reads_the_gallery_and_the_dmm_preview_from_one_request(self):
        payload = {
            "gallery": [
                {
                    "image_full": (
                        "https://pics.dmm.co.jp/digital/video/ipx00123/"
                        "ipx00123jp-1.jpg"
                    )
                },
                {"image_thumb": "http://insecure.example/skip.jpg"},
            ],
            "sample_url": SAMPLE,
        }
        with mock.patch(
            "urllib.request.urlopen",
            return_value=FakeResponse(json.dumps(payload)),
        ) as opened:
            urls, sample = r18.r18_media("https://r18.dev/x/json")
        self.assertEqual(
            urls,
            [
                "https://pics.dmm.co.jp/digital/video/ipx00123/"
                "ipx00123jp-1.jpg"
            ],
        )
        self.assertEqual(sample, SAMPLE)
        self.assertEqual(opened.call_count, 1)

    def test_a_work_without_a_preview_answers_an_empty_string(self):
        payload = {"gallery": []}
        with mock.patch(
            "urllib.request.urlopen",
            return_value=FakeResponse(json.dumps(payload)),
        ):
            self.assertEqual(r18.r18_media("https://r18.dev/x/json"), ([], ""))

    def test_a_dmm_link_maps_to_the_r18_json_by_its_content_id(self):
        self.assertEqual(
            r18.dmm_json_url([{"url": DMM_URL}]),
            "https://r18.dev/videos/vod/movies/detail/-/combined=ipx00123/json",
        )

    def test_the_video_site_also_names_the_content_id(self):
        self.assertEqual(
            r18.dmm_json_url(
                [
                    {
                        "url": (
                            "https://video.dmm.co.jp/av/content/"
                            "?id=ipx00123"
                        )
                    }
                ]
            ),
            "https://r18.dev/videos/vod/movies/detail/-/combined=ipx00123/json",
        )

    def test_an_r18_link_carries_no_dmm_content_id(self):
        self.assertEqual(r18.dmm_content_id([{"url": R18_URL}]), None)

    def test_recognises_a_dmm_preview(self):
        self.assertTrue(r18.is_sample(SAMPLE))
        self.assertFalse(
            r18.is_sample("https://cvs.dt18.com/scenes/3/6/2546/137737.mp4")
        )
        self.assertFalse(r18.is_sample(DMM_URL))
