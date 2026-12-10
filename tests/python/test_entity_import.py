"""The quick import's backend op: find, link, or create one source entity."""

import pathlib
import sys
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.services.importer import entities  # noqa: E402

ENDPOINT = "https://stashdb.org/graphql"


class FakeStash:
    """The GraphQL surface this op walks: entity lookups and create/update."""

    def __init__(self, entities=None, create_errors=None):
        self.entities = entities or {}
        self.create_errors = create_errors or {}
        self.created = []
        self.updated = []

    def stash_boxes(self):
        return [{"endpoint": ENDPOINT, "api_key": "k", "name": "Box"}]

    def matching(self, key, variables):
        rows = self.entities.get(key, [])
        criteria = (variables or {}).get("f") or {}
        links = criteria.get("stash_ids_endpoint")
        if isinstance(links, dict):
            wanted = {str(item) for item in links.get("stash_ids") or []}
            return [
                row
                for row in rows
                if any(
                    str(link.get("stash_id")) in wanted
                    for link in row.get("stash_ids") or []
                )
            ]
        name = criteria.get("name")
        if isinstance(name, dict):
            return [
                row for row in rows if row.get("name") == name.get("value")
            ]
        alias = criteria.get("aliases")
        if isinstance(alias, dict):
            return [
                row
                for row in rows
                if alias.get("value") in (row.get("aliases") or [])
            ]
        return rows

    def graphql(self, query, variables=None):
        for root, key in (
            ("findPerformers", "performers"),
            ("findStudios", "studios"),
            ("findTags", "tags"),
        ):
            if root in query:
                return {root: {key: self.matching(key, variables)}}
        for mutation in ("performerCreate", "studioCreate", "tagCreate"):
            if mutation in query:
                message = self.create_errors.get(mutation)
                if message:
                    raise RuntimeError("GQL error: [{'message': %r}]" % message)
                self.created.append(
                    (mutation, dict((variables or {}).get("input") or {}))
                )
                return {mutation: {"id": "new-" + mutation[:3]}}
        for mutation in ("performerUpdate", "studioUpdate", "tagUpdate"):
            if mutation in query:
                self.updated.append(
                    (mutation, dict((variables or {}).get("input") or {}))
                )
                return {
                    mutation: {
                        "id": str((variables or {}).get("input", {}).get("id"))
                    }
                }
        return {}


def detail_for(mapping):
    """Patch BoxAccess.detail: `mapping[(kind, box_id)]`, else `mapping[kind]`."""

    def detail(_self, _endpoint, kind, box_id):
        return mapping.get((kind, box_id)) or mapping.get(kind) or {}

    return mock.patch.object(entities.BoxAccess, "detail", detail)


def import_op(stash, kind, box_id, name="Alice"):
    return entities.import_entity(
        None,
        {
            "kind": kind,
            "endpoint": ENDPOINT,
            "stash_id": box_id,
            "name": name,
        },
        "",
        stash,
    )


class EntityImportTest(unittest.TestCase):
    def test_a_linked_record_is_already_imported(self):
        stash = FakeStash(
            entities={
                "performers": [
                    {
                        "id": "p1",
                        "name": "Alice",
                        "stash_ids": [
                            {"endpoint": ENDPOINT, "stash_id": "box-1"}
                        ],
                    }
                ]
            }
        )

        result = import_op(stash, "performer", "box-1")

        self.assertEqual(result["id"], "p1")
        self.assertFalse(result["created"])
        self.assertFalse(result["linked"])
        self.assertEqual(stash.created, [])
        self.assertEqual(stash.updated, [])

    def test_a_name_match_is_linked_to_the_source(self):
        stash = FakeStash(
            entities={
                "performers": [{"id": "p2", "name": "Alice", "stash_ids": []}]
            }
        )

        result = import_op(stash, "performer", "box-1")

        self.assertEqual(result["id"], "p2")
        self.assertFalse(result["created"])
        self.assertTrue(result["linked"])
        self.assertEqual(stash.created, [])
        mutation, payload = stash.updated[0]
        self.assertEqual(mutation, "performerUpdate")
        self.assertEqual(payload["id"], "p2")
        self.assertEqual(len(payload["stash_ids"]), 1)
        self.assertEqual(payload["stash_ids"][0]["endpoint"], ENDPOINT)
        self.assertEqual(payload["stash_ids"][0]["stash_id"], "box-1")

    def test_creates_a_performer_with_the_source_fields(self):
        stash = FakeStash()
        detail = {
            "name": "Alice",
            "aliases": ["Ali"],
            "images": [{"url": "https://img.test/a.jpg"}],
            "gender": "FEMALE",
            "birth_date": "1990-01-02",
            "country": "JP",
            "ethnicity": "Asian",
            "hair_color": "Black",
            "eye_color": "Brown",
            "height": 165,
            "band_size": 86,
            "cup_size": "D",
            "waist_size": 58,
            "hip_size": 85,
            "breast_type": "NATURAL",
            "career_start_year": 2010,
            "career_end_year": 2020,
            "tattoos": [{"location": "Left arm", "description": "flower"}],
            "piercings": [{"location": "Ear", "description": ""}],
        }

        with detail_for({"performer": detail}):
            result = import_op(stash, "performer", "box-1")

        self.assertEqual(result["id"], "new-per")
        self.assertTrue(result["created"])
        self.assertFalse(result["linked"])
        mutation, payload = stash.created[0]
        self.assertEqual(mutation, "performerCreate")
        self.assertEqual(payload["name"], "Alice")
        self.assertEqual(payload["stash_ids"][0]["stash_id"], "box-1")
        self.assertEqual(payload["image"], "https://img.test/a.jpg")
        self.assertEqual(payload["measurements"], "86D-58-85")
        self.assertEqual(payload["fake_tits"], "NATURAL")
        self.assertEqual(payload["career_start"], "2010")
        self.assertEqual(payload["career_end"], "2020")
        self.assertEqual(payload["tattoos"], "Left arm: flower")
        self.assertEqual(payload["piercings"], "Ear")

    def test_a_created_studio_creates_its_parent_first(self):
        stash = FakeStash()
        child = {
            "name": "Child Studio",
            "aliases": [],
            "images": [],
            "details": "About the child",
            "parent": {"id": "parent-1", "name": "Parent Studio"},
        }
        parent = {"name": "Parent Studio", "aliases": [], "images": []}

        with detail_for(
            {("studio", "child-1"): child, ("studio", "parent-1"): parent}
        ):
            result = import_op(stash, "studio", "child-1", name="Child Studio")

        self.assertEqual(result["id"], "new-stu")
        studios = [
            payload
            for mutation, payload in stash.created
            if mutation == "studioCreate"
        ]
        self.assertEqual(
            [payload["name"] for payload in studios],
            ["Parent Studio", "Child Studio"],
        )
        self.assertNotIn("parent_id", studios[0])
        self.assertEqual(studios[1]["parent_id"], "new-stu")
        self.assertEqual(studios[1]["details"], "About the child")

    def test_a_tag_keeps_its_image_when_the_source_has_one(self):
        stash = FakeStash()
        detail = {
            "name": "Drama",
            "description": "About",
            "aliases": [],
            "images": [{"url": "https://img.test/t.jpg"}],
        }

        with detail_for({"tag": detail}):
            result = import_op(stash, "tag", "tag-1", name="Drama")

        self.assertEqual(result["id"], "new-tag")
        mutation, payload = stash.created[0]
        self.assertEqual(mutation, "tagCreate")
        self.assertEqual(payload["image"], "https://img.test/t.jpg")
        self.assertEqual(payload["description"], "About")

    def test_an_ambiguous_name_is_refused(self):
        stash = FakeStash(
            entities={
                "performers": [
                    {"id": "p1", "name": "Alice", "stash_ids": []},
                    {"id": "p2", "name": "Alice", "stash_ids": []},
                ]
            }
        )

        result = import_op(stash, "performer", "box-1")

        self.assertIsNone(result["id"])
        self.assertFalse(result["created"])
        self.assertEqual(result["warnings"][0]["reason"], "ambiguous_name")
        self.assertEqual(stash.created, [])

    def test_a_creation_collision_is_a_warning(self):
        stash = FakeStash(
            create_errors={
                "performerCreate": "performer with name 'Alice' already exists"
            }
        )
        detail = {"name": "Alice", "aliases": [], "images": []}

        with detail_for({"performer": detail}):
            result = import_op(stash, "performer", "box-1")

        self.assertIsNone(result["id"])
        self.assertFalse(result["created"])
        self.assertEqual(result["warnings"][0]["reason"], "name_exists")

    def test_an_unknown_kind_is_an_error(self):
        with self.assertRaises(ValueError):
            import_op(FakeStash(), "scene", "box-1")


if __name__ == "__main__":
    unittest.main()
