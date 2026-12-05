#!/usr/bin/env python3
"""Consistency check: every field name in config.example.json must exist in scripts/sharepoint-schema.json
(lookup columns are exposed by Graph as <InternalName>LookupId). Also validates the schema itself.
Exit code 1 on any problem."""
import json, pathlib, sys

root = pathlib.Path(__file__).resolve().parents[2]
cfg = json.loads((root / "config.example.json").read_text(encoding="utf-8"))
schema = json.loads((root / "scripts" / "sharepoint-schema.json").read_text(encoding="utf-8"))
lists = {l["key"]: l for l in schema["lists"]}
problems = []


def graph_names(lst):
    names = {"Title", "FileLeafRef", "LinkFilename"}
    for c in lst["columns"]:
        names.add(c["internalName"])
        if c["type"].startswith("Lookup"):
            names.add(c["internalName"] + "LookupId")
    return names


def check(label, mapping, lst):
    ok = graph_names(lst)
    for logical, field in mapping.items():
        if field not in ok:
            problems.append(f"{label}.{logical} -> '{field}' not in schema list '{lst['title']}'")


check("sharePoint.registerFields", cfg["sharePoint"]["registerFields"], lists["register"])
check("sharePoint.documentFields", cfg["sharePoint"]["documentFields"], lists["documents"])
check("licenses.fields", cfg["licenses"]["fields"], lists["licenses"])

# schema sanity
for l in schema["lists"]:
    seen = set()
    for c in l["columns"]:
        n = c["internalName"]
        if n in seen:
            problems.append(f"duplicate column {n} in {l['title']}")
        seen.add(n)
        if " " in n:
            problems.append(f"internal name with space: {n}")
        if c["type"] == "Choice" and not c.get("fillIn") and not c.get("choices"):
            problems.append(f"Choice column without choices: {l['title']}.{n}")
    for v in l.get("views", []):
        if "<Where>" not in v["query"] and "<OrderBy>" not in v["query"]:
            problems.append(f"suspicious view query: {l['title']}/{v['title']}")

if problems:
    print("\n".join("PROBLEM: " + p for p in problems))
    sys.exit(1)
print(f"schema OK: {sum(len(l['columns']) for l in schema['lists'])} columns in {len(schema['lists'])} lists; config field names all resolve")
