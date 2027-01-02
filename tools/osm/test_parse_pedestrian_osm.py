import importlib.util
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).with_name("parse-pedestrian-osm.py")
SPEC = importlib.util.spec_from_file_location("parse_pedestrian_osm", SCRIPT)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class PedestrianOsmParserTests(unittest.TestCase):
    def test_keeps_only_pedestrian_route_relations_and_referenced_way_geometry(self):
        xml = """<?xml version="1.0" encoding="UTF-8"?>
        <osm version="0.6" generator="test">
          <node id="1" lat="50.8400" lon="16.4800" />
          <node id="2" lat="50.8410" lon="16.4810" />
          <node id="3" lat="50.8420" lon="16.4820" />
          <way id="10" version="3">
            <nd ref="1" /><nd ref="2" /><nd ref="3" />
            <tag k="highway" v="path" />
            <tag k="foot" v="yes" />
            <tag k="access" v="private" />
            <tag k="contact:email" v="personal@example.test" />
            <tag k="description" v="Private way note" />
            <tag k="contact:email" v="personal@example.test" />
            <tag k="description" v="Private way note" />
          </way>
          <relation id="100" version="4" timestamp="2026-12-31T12:00:00Z">
            <member type="way" ref="10" role="backward" />
            <tag k="type" v="route" />
            <tag k="route" v="hiking" />
            <tag k="name" v="Szlak czerwony" />
            <tag k="operator" v="Jan Kowalski" />
            <tag k="contact:email" v="personal@example.test" />
            <tag k="operator" v="Jan Kowalski" />
            <tag k="contact:email" v="personal@example.test" />
          </relation>
          <relation id="200">
            <member type="way" ref="10" role="" />
            <tag k="type" v="route" />
            <tag k="route" v="horse" />
            <tag k="name" v="Trasa konna" />
          </relation>
          <relation id="300">
            <member type="way" ref="10" role="" />
            <tag k="type" v="superroute" />
            <tag k="route" v="hiking" />
            <tag k="name" v="Szlak nadrzędny" />
          </relation>
          <relation id="400">
            <member type="way" ref="10" role="" />
            <tag k="type" v="route" />
            <tag k="route" v="foot" />
            <tag k="name" v="Szlak pieszy" />
          </relation>
        </osm>"""
        with tempfile.TemporaryDirectory() as directory:
            input_path = Path(directory) / "sample.osm"
            input_path.write_text(xml, encoding="utf-8")
            elements = MODULE.parse_osm_xml(input_path)

        self.assertEqual([item["id"] for item in elements if item["type"] == "relation"], [100, 400])
        way = next(item for item in elements if item["type"] == "way")
        self.assertEqual(way["nodes"], [1, 2, 3])
        self.assertEqual(way["geometry"], [
            {"lon": 16.4800, "lat": 50.8400},
            {"lon": 16.4810, "lat": 50.8410},
            {"lon": 16.4820, "lat": 50.8420},
        ])
        self.assertEqual(way["tags"]["foot"], "yes")
        self.assertEqual(way["tags"]["access"], "private")
        self.assertEqual(set(way["tags"]), {"access", "foot"})
        self.assertEqual(set(way["tags"]), {"access", "foot"})
        hiking = next(item for item in elements if item["type"] == "relation" and item["id"] == 100)
        self.assertEqual(hiking["members"], [{"type": "way", "ref": 10, "role": "backward"}])
        self.assertNotIn("version", hiking)
        self.assertNotIn("timestamp", hiking)
        self.assertEqual(set(hiking["tags"]), {"type", "route", "name"})

        serialized = repr(elements)
        self.assertNotIn("personal@example.test", serialized)
        self.assertNotIn("Jan Kowalski", serialized)
        self.assertNotIn("Private way note", serialized)
        self.assertNotIn("'uid'", serialized)
        self.assertNotIn("'changeset'", serialized)

    def test_rejects_source_with_contributor_personal_metadata(self):
        xml = """<osm version="0.6">
          <node id="1" lat="50.84" lon="16.48" user="personal-name" uid="42" changeset="99" />
        </osm>"""
        with tempfile.TemporaryDirectory() as directory:
            input_path = Path(directory) / "personal.osm"
            input_path.write_text(xml, encoding="utf-8")
            with self.assertRaisesRegex(RuntimeError, "contributor metadata"):
                MODULE.parse_osm_xml(input_path)

    def test_rejects_extract_without_pedestrian_relations(self):
        xml = """<osm version="0.6">
          <node id="1" lat="50.84" lon="16.48" />
          <node id="2" lat="50.85" lon="16.49" />
          <way id="10"><nd ref="1"/><nd ref="2"/></way>
          <relation id="20">
            <member type="way" ref="10" role="" />
            <tag k="type" v="route" />
            <tag k="route" v="horse" />
          </relation>
        </osm>"""
        with tempfile.TemporaryDirectory() as directory:
            input_path = Path(directory) / "empty.osm"
            input_path.write_text(xml, encoding="utf-8")
            with self.assertRaisesRegex(RuntimeError, "no route=hiking/foot/walking"):
                MODULE.parse_osm_xml(input_path)


    def test_parses_explicit_connector_ways_with_a_narrow_tag_allowlist(self):
        xml = """<?xml version="1.0" encoding="UTF-8"?>
        <osm version="0.6" generator="test">
          <node id="10" lat="50.8220" lon="16.4898" />
          <node id="11" lat="50.8221" lon="16.4899" />
          <node id="12" lat="50.8222" lon="16.4900" />
          <way id="532491244">
            <nd ref="10" /><nd ref="11" /><nd ref="12" />
            <tag k="highway" v="track" />
            <tag k="name" v="Hodowlana" />
            <tag k="foot" v="yes" />
            <tag k="access" v="private" />
            <tag k="contact:email" v="private@example.test" />
            <tag k="description" v="Do not copy" />
          </way>
        </osm>"""
        with tempfile.TemporaryDirectory() as directory:
            input_path = Path(directory) / "connector.osm"
            input_path.write_text(xml, encoding="utf-8")
            connectors = MODULE.parse_osm_connector_ways(input_path)

        self.assertEqual(len(connectors), 1)
        self.assertEqual(connectors[0]["id"], "532491244")
        self.assertEqual(connectors[0]["nodeIds"], ["10", "11", "12"])
        self.assertEqual(connectors[0]["geometry"], [
            {"lon": 16.4898, "lat": 50.8220},
            {"lon": 16.4899, "lat": 50.8221},
            {"lon": 16.4900, "lat": 50.8222},
        ])
        self.assertEqual(connectors[0]["tags"], {
            "highway": "track",
            "name": "Hodowlana",
            "foot": "yes",
            "access": "private",
        })
        serialized = repr(connectors)
        self.assertNotIn("private@example.test", serialized)
        self.assertNotIn("Do not copy", serialized)

    def test_rejects_connector_extract_with_contributor_personal_metadata(self):
        xml = """<osm version="0.6">
          <node id="10" lat="50.82" lon="16.48" user="mapper" uid="42" changeset="99" />
        </osm>"""
        with tempfile.TemporaryDirectory() as directory:
            input_path = Path(directory) / "personal-connector.osm"
            input_path.write_text(xml, encoding="utf-8")
            with self.assertRaisesRegex(RuntimeError, "contributor metadata"):
                MODULE.parse_osm_connector_ways(input_path)


if __name__ == "__main__":
    unittest.main()
