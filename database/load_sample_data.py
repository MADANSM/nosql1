"""
Load the synthetic sample dataset into Neo4j.

The script is a thin, readable ETL step:
  1. read database/sample_data.json (validated by validate_sample_data.py)
  2. create one node per record with the labels [Entity, <Type>]
  3. create relationships by matching the two endpoint ids

Every node is tagged with `fictional: true` and `data_source: 'synthetic'`
so the application can label it as sample data.

Usage:
  python database/load_sample_data.py            # add sample data
  python database/load_sample_data.py --reset    # wipe sample data first
  python database/load_sample_data.py --schema   # only (re)create constraints
"""
import argparse
import json
import os
import sys
import time
from pathlib import Path

import certifi
from dotenv import load_dotenv
from neo4j import GraphDatabase

os.environ.setdefault("SSL_CERT_FILE", certifi.where())

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")

DATA_FILE = Path(__file__).with_name("sample_data.json")
SCHEMA_FILE = Path(__file__).with_name("schema.cypher")

NEO4J_URI = os.getenv("NEO4J_URI", "bolt://localhost:7687")
NEO4J_USER = os.getenv("NEO4J_USER", "neo4j")
NEO4J_PASSWORD = os.getenv("NEO4J_PASSWORD", "password")
NEO4J_DATABASE = os.getenv("NEO4J_DATABASE", "neo4j")

# JSON collection -> Neo4j label
COLLECTION_LABELS = {
    "persons": "Person",
    "organizations": "Organization",
    "incidents": "Incident",
    "locations": "Location",
    "vehicles": "Vehicle",
    "phone_numbers": "PhoneNumber",
    "evidence": "Evidence",
}

# Whitelist: a relationship type is only ever inserted into a query text
# if it appears in this set.
RELATIONSHIP_TYPES = {
    "KNOWS", "MEMBER_OF", "ASSOCIATED_WITH", "INVOLVED_IN",
    "LOCATED_AT", "USED_VEHICLE", "CONNECTED_TO", "LINKED_TO_EVIDENCE",
}


def run_schema(driver):
    """Execute every statement in schema.cypher (comments and blank lines skipped)."""
    statements = []
    for line in SCHEMA_FILE.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line.startswith("//") or not line:
            continue
        statements.append(line)
        if line.endswith(";"):
            yield " ".join(statements).strip().rstrip(";")
            statements = []


def create_schema(driver):
    with driver.session(database=NEO4J_DATABASE) as session:
        for statement in run_schema(driver):
            session.run(statement)
    print("Schema created (constraints and indexes are up to date).")


def reset_sample_data(driver):
    """Delete all sample entities and their relationships."""
    with driver.session(database=NEO4J_DATABASE) as session:
        # The sample dataset is tiny, so a single DELETE is fine. For very large
        # graphs use batched deletes:
        #   MATCH (n:Entity) CALL (n) { DETACH DELETE n } IN TRANSACTIONS OF 10000 ROWS
        session.run("MATCH (n:Entity) DETACH DELETE n").consume()
        # Keep real user accounts; remove only sample data and audit entries.
        session.run("MATCH (a:AuditLog) DETACH DELETE a").consume()
    print("Existing sample data removed.")


def load_nodes(session, label, records):
    # UNWIND turns the list parameter into rows -> one query per collection.
    session.run(
        f"""
        UNWIND $records AS record
        MERGE (n:Entity {{id: record.id}})
        SET n:{label},
            n += record,
            n.fictional = true,
            n.data_source = 'synthetic'
        """,
        records=records,
    ).consume()
    print(f"  {label:13s} {len(records):4d} nodes")


def load_relationships(session, relationships):
    """Create relationships, one parameterized query per relationship type.

    Cypher does not allow a relationship type to be a parameter, so we group
    the rows by type and insert the (whitelisted) type into the query text.
    """
    by_type = {}
    for rel in relationships:
        by_type.setdefault(rel["type"], []).append(rel)

    total = 0
    for rel_type, rels in sorted(by_type.items()):
        if rel_type not in RELATIONSHIP_TYPES:
            raise ValueError(f"Unknown relationship type: {rel_type}")
        rows = [
            {"source": r["source"], "target": r["target"], "props": r.get("properties", {})}
            for r in rels
        ]
        result = session.run(
            f"""
            UNWIND $rows AS row
            MATCH (a:Entity {{id: row.source}})
            MATCH (b:Entity {{id: row.target}})
            CREATE (a)-[r:{rel_type}]->(b)
            SET r += row.props
            RETURN count(r) AS created
            """,
            rows=rows,
        )
        created = result.single()["created"]
        total += created
        print(f"  {rel_type:20s} {created:4d}")
    print(f"  {'TOTAL':20s} {total:4d} relationships")


def main() -> int:
    parser = argparse.ArgumentParser(description="Load the synthetic sample dataset.")
    parser.add_argument("--reset", action="store_true", help="delete sample data first")
    parser.add_argument("--schema", action="store_true", help="only create constraints/indexes")
    args = parser.parse_args()

    driver = GraphDatabase.driver(NEO4J_URI, auth=(NEO4J_USER, NEO4J_PASSWORD))
    try:
        driver.verify_connectivity()
        create_schema(driver)
        if args.schema:
            return 0

        data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
        if args.reset:
            reset_sample_data(driver)

        print("Loading nodes...")
        with driver.session(database=NEO4J_DATABASE) as session:
            for collection, label in COLLECTION_LABELS.items():
                load_nodes(session, label, data[collection])
            print("Loading relationships...")
            load_relationships(session, data["relationships"])

            counts = session.run(
                """
                MATCH (n:Entity) WITH count(n) AS nodes
                MATCH ()-[r]->() WHERE type(r) <> 'PERFORMED'
                RETURN nodes, count(r) AS rels
                """
            ).single()
        print(f"Done: {counts['nodes']} entity nodes, {counts['rels']} relationships "
              f"({time.strftime('%Y-%m-%d %H:%M:%S')}).")
        return 0
    finally:
        driver.close()


if __name__ == "__main__":
    sys.exit(main())
