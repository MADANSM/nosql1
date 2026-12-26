"""
Validate the synthetic dataset before it is loaded into Neo4j.

Checks:
  * the JSON file parses,
  * every node id is unique,
  * every relationship points at two ids that exist,
  * relationship types are one of the eight types used by the system,
  * required properties are present for every node type.

Run:  python database/validate_sample_data.py
"""
import json
import sys
from collections import Counter
from pathlib import Path

DATA_FILE = Path(__file__).with_name("sample_data.json")

# node collection -> required properties
NODE_TYPES = {
    "persons": {"id", "name", "status"},
    "organizations": {"id", "name", "org_type", "status"},
    "incidents": {"id", "title", "category", "date", "status"},
    "locations": {"id", "name", "district"},
    "vehicles": {"id", "plate"},
    "phone_numbers": {"id", "number"},
    "evidence": {"id", "description"},
}

RELATIONSHIP_TYPES = {
    "KNOWS", "MEMBER_OF", "ASSOCIATED_WITH", "INVOLVED_IN",
    "LOCATED_AT", "USED_VEHICLE", "CONNECTED_TO", "LINKED_TO_EVIDENCE",
}


def main() -> int:
    data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    errors = []
    all_ids = {}

    for collection, required in NODE_TYPES.items():
        for node in data.get(collection, []):
            missing = required - node.keys()
            if missing:
                errors.append(f"{collection}: {node.get('id')} is missing {sorted(missing)}")
            if node["id"] in all_ids:
                errors.append(f"duplicate id {node['id']} in {collection}")
            all_ids[node["id"]] = collection

    type_counts = Counter()
    for rel in data.get("relationships", []):
        type_counts[rel["type"]] += 1
        if rel["source"] not in all_ids:
            errors.append(f"relationship source {rel['source']} does not exist")
        if rel["target"] not in all_ids:
            errors.append(f"relationship target {rel['target']} does not exist")
        if rel["type"] not in RELATIONSHIP_TYPES:
            errors.append(f"unknown relationship type {rel['type']}")

    print("Node counts:")
    for collection in NODE_TYPES:
        print(f"  {collection:15s} {len(data.get(collection, [])):4d}")
    print(f"  {'TOTAL':15s} {len(all_ids):4d}")
    print("Relationship counts:")
    for rel_type, count in sorted(type_counts.items()):
        print(f"  {rel_type:20s} {count:4d}")
    print(f"  {'TOTAL':20s} {sum(type_counts.values()):4d}")

    if errors:
        print("\nERRORS:")
        for error in errors:
            print("  -", error)
        return 1
    print("\nDataset is valid.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
