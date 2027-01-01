#!/usr/bin/env python3
"""Convert a reference-complete, pedestrian-route-filtered OSM XML extract to builder input.

The input must be produced from a public BBBike OSM PBF using:
  osmium tags-filter input.osm.pbf -o pedestrian-routes.osm.pbf r/route=hiking,foot,walking
  osmium cat pedestrian-routes.osm.pbf -o pedestrian-routes.osm

No contributor user names, user IDs, or changeset IDs are copied.
"""
from __future__ import annotations

import json
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

PEDESTRIAN_ROUTE_TYPES = {"hiking", "foot", "walking"}
RELATION_TAG_ALLOWLIST = {
    "type", "route", "name", "ref", "network", "colour", "osmc:symbol", "symbol",
    "from", "to", "distance", "roundtrip",
}
WAY_TAG_ALLOWLIST = {"access", "foot"}


def selected_tags(element: ET.Element, allowed_keys: set[str]) -> dict[str, str]:
    return {
        child.attrib["k"]: child.attrib["v"]
        for child in element.findall("tag")
        if child.attrib.get("k") in allowed_keys and "v" in child.attrib
    }


def parse_osm_xml(input_path: Path) -> list[dict]:
    node_locations: dict[str, tuple[float, float]] = {}
    ways_by_id: dict[str, dict] = {}
    route_relations: list[dict] = []

    for _, element in ET.iterparse(input_path, events=("end",)):
        object_type = element.tag
        if any(key in element.attrib for key in ("user", "uid", "changeset")):
            raise RuntimeError(
                "The source contains contributor metadata (user/uid/changeset); "
                "this pipeline accepts only public extracts without contributor personal data."
            )

        if object_type == "node":
            node_id = element.attrib.get("id")
            lon = element.attrib.get("lon")
            lat = element.attrib.get("lat")
            if node_id and lon is not None and lat is not None:
                try:
                    node_locations[node_id] = (float(lon), float(lat))
                except ValueError:
                    pass

        elif object_type == "way":
            way_id = element.attrib.get("id")
            if way_id:
                node_ids = [nd.attrib.get("ref") for nd in element.findall("nd")]
                geometry = []
                for node_id in node_ids:
                    location = node_locations.get(node_id or "")
                    if location is None:
                        geometry.append({"lon": None, "lat": None})
                    else:
                        geometry.append({"lon": location[0], "lat": location[1]})
                ways_by_id[way_id] = {
                    "type": "way",
                    "id": int(way_id),
                    "nodes": [int(node_id) if node_id and node_id.isdigit() else node_id for node_id in node_ids],
                    "geometry": geometry,
                    "tags": selected_tags(element, WAY_TAG_ALLOWLIST),
                }

        elif object_type == "relation":
            relation_tags = selected_tags(element, RELATION_TAG_ALLOWLIST)
            if relation_tags.get("type") == "route" and relation_tags.get("route") in PEDESTRIAN_ROUTE_TYPES:
                relation_id = element.attrib.get("id")
                if relation_id:
                    members = []
                    for member in element.findall("member"):
                        member_type = member.attrib.get("type")
                        member_ref = member.attrib.get("ref")
                        if not member_type or not member_ref:
                            continue
                        members.append({
                            "type": member_type,
                            "ref": int(member_ref) if member_ref.isdigit() else member_ref,
                            "role": member.attrib.get("role", ""),
                        })
                    relation = {
                        "type": "relation",
                        "id": int(relation_id),
                        "members": members,
                        "tags": relation_tags,
                    }
                    if element.attrib.get("version"):
                        relation["version"] = int(element.attrib["version"])
                    if element.attrib.get("timestamp"):
                        relation["timestamp"] = element.attrib["timestamp"]
                    route_relations.append(relation)

        if object_type in {'node', 'way', 'relation'}:
            element.clear()

    needed_way_ids = {
        str(member["ref"])
        for relation in route_relations
        for member in relation["members"]
        if member["type"] == "way"
    }
    selected_ways = [
        way for way_id, way in ways_by_id.items()
        if way_id in needed_way_ids
    ]
    selected_ways.sort(key=lambda way: way["id"])
    route_relations.sort(key=lambda relation: relation["id"])

    if not route_relations:
        raise RuntimeError("The BBBike extract contains no route=hiking/foot/walking relations.")
    if not selected_ways:
        raise RuntimeError("The selected pedestrian relations do not reference any ways.")

    return selected_ways + route_relations


def main() -> int:
    if len(sys.argv) != 3:
        print("Usage: parse-pedestrian-osm.py INPUT.osm OUTPUT.json", file=sys.stderr)
        return 2

    input_path = Path(sys.argv[1])
    output_path = Path(sys.argv[2])
    if not input_path.is_file():
        print(f"Input OSM XML not found: {input_path}", file=sys.stderr)
        return 2

    elements = parse_osm_xml(input_path)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8") as output:
        json.dump({"elements": elements}, output, ensure_ascii=False, separators=(",", ":"))

    relation_count = sum(element["type"] == "relation" for element in elements)
    way_count = sum(element["type"] == "way" for element in elements)
    print(f"Prepared {relation_count} pedestrian relations and {way_count} referenced ways.")
    print("Contributor usernames, user IDs and changeset IDs were not copied.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
