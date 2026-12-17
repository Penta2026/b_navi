"""Normalize clipped OSM road extracts to the existing reference builder input.
Both inputs are complete-way road-only XML extracts. Never infer missing nodes.
OSM contributors / ODbL. Retain node tags and reject inconsistent duplicates.
"""
import json, sys, xml.etree.ElementTree as ET
from pathlib import Path

nodes, ways = {}, {}
for filename in sys.argv[1:]:
    root = ET.parse(filename).getroot()
    for e in root:
        if e.tag not in ("node", "way"):
            continue
        id = int(e.attrib["id"])
        tags = {t.attrib["k"]: t.attrib["v"] for t in e.findall("tag")}
        if e.tag == "node":
            obj = {"type":"node","id":id,"lat":float(e.attrib["lat"]),"lon":float(e.attrib["lon"]),"tags":tags}
            dest = nodes
        else:
            obj = {"type":"way","id":id,"nodes":[int(n.attrib["ref"]) for n in e.findall("nd")],"tags":tags}
            dest = ways
        if id in dest and dest[id] != obj:
            raise RuntimeError(f"Source snapshots disagree: {e.tag} {id}")
        dest[id] = obj

ordinary = {"trunk","primary","secondary","tertiary","unclassified","residential","trunk_link","primary_link","secondary_link","tertiary_link","unclassified_link","residential_link"}
def near_gate(n):
    lat, lon = n["lat"], n["lon"]
    return (34.643 <= lat <= 34.677 and 135.045 <= lon <= 135.086) or (34.157 <= lat <= 34.192 and 134.558 <= lon <= 134.598)

used, result = set(), []
for w in ways.values():
    kind = w["tags"].get("highway")
    ids = w["nodes"]
    present = [nodes[i] for i in ids if i in nodes]
    if kind not in ("motorway","motorway_link") and not (kind in ordinary and any(near_gate(n) for n in present)):
        continue
    if len(present) != len(ids):
        # Complete ways only; missing nodes cannot be interpolated.
        continue
    used.update(ids)
    result.append({**w,"geometry":[{"lat":n["lat"],"lon":n["lon"]} for n in present]})
data = {"elements":[nodes[i] for i in sorted(used)]+sorted(result,key=lambda w:w["id"]),"osm3s":{"timestamp_osm_base":None}}
Path("akashi-evidence/osm.json").write_text(json.dumps(data,separators=(",",":"),ensure_ascii=False),encoding="utf-8")
print("PBF_EXTRACT",len(used),len(result))
