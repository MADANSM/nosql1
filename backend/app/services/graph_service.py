"""Graph queries: the network view, neighbours, paths, shared connections and
relationship CRUD.  Everything here is plain Cypher executed with parameters;
labels and relationship types are only ever interpolated after being checked
against the whitelist in app.core.schema.
"""
import uuid
from datetime import datetime, timezone

from neo4j import Session

from app.core.exceptions import AppError, conflict, not_found
from app.core.schema import ENTITY_LABELS, ENTITY_TYPES, RELATIONSHIP_TYPES, relationship_allowed
from app.services.entity_service import get_entity, to_entity

GRAPH_NAME = "crime-network"

# Which relationship properties each type may carry (validated by the API)
REL_PROPERTIES = {
    "KNOWS": {"weight": int, "since": int, "notes": str},
    "MEMBER_OF": {"role": str, "since": int},
    "ASSOCIATED_WITH": {"role": str},
    "INVOLVED_IN": {"role": str},
    "LOCATED_AT": {"role": str},
    "USED_VEHICLE": {"role": str},
    "CONNECTED_TO": {"role": str, "call_count": int, "period": str},
    "LINKED_TO_EVIDENCE": {"role": str},
}


def _check_labels(labels: list[str] | None) -> list[str]:
    if not labels:
        return list(ENTITY_LABELS)
    bad = [l for l in labels if l not in ENTITY_LABELS]
    if bad:
        raise AppError(400, "invalid_label", f"Unknown entity type(s): {', '.join(bad)}")
    return list(dict.fromkeys(labels))


def _check_rel_types(rel_types: list[str] | None) -> list[str]:
    if not rel_types:
        return list(RELATIONSHIP_TYPES)
    bad = [t for t in rel_types if t not in RELATIONSHIP_TYPES]
    if bad:
        raise AppError(400, "invalid_relationship", f"Unknown relationship type(s): {', '.join(bad)}")
    return list(dict.fromkeys(rel_types))


def _visible(props: dict, user: dict) -> bool:
    """Viewers never see records marked as sensitive."""
    return user["role"] != "viewer" or props.get("sensitivity") != "sensitive"


def _node_from_driver(node, degree: int = 0) -> dict:
    props = dict(node)
    return to_entity(props, list(node.labels), degree)


def _edge_id(source: str, rel_type: str, target: str, counter: dict) -> str:
    key = f"{source}|{rel_type}|{target}"
    n = counter.get(key, 0)
    counter[key] = n + 1
    return f"{key}|{n}"


def _edge_from_driver(rel, counter: dict) -> dict:
    source_id = rel.start_node["id"]
    target_id = rel.end_node["id"]
    return {
        "id": _edge_id(source_id, rel.type, target_id, counter),
        "source": source_id,
        "target": target_id,
        "type": rel.type,
        "properties": dict(rel),
    }


def _degree_map(session: Session, ids: list[str]) -> dict:
    if not ids:
        return {}
    rows = session.run(
        "MATCH (n:Entity) WHERE n.id IN $ids RETURN n.id AS id, count { (n)--() } AS degree",
        ids=ids,
    ).data()
    return {r["id"]: r["degree"] for r in rows}


# ---------------------------------------------------------------------------
# Network view
# ---------------------------------------------------------------------------
def get_graph(
    session: Session,
    user: dict,
    labels: list[str] | None = None,
    rel_types: list[str] | None = None,
    limit: int = 60,
    center: str | None = None,
    depth: int = 1,
) -> dict:
    """Return nodes and edges for the explorer.

    With `center`: the ego network of that entity up to `depth` hops.
    Without: the `limit` most connected entities of the selected labels.
    """
    labels = _check_labels(labels)
    rel_types = _check_rel_types(rel_types)
    depth = max(1, min(int(depth), 3))
    counter: dict = {}
    nodes: dict[str, dict] = {}
    edges: dict[str, dict] = {}

    if center:
        get_entity(session, center, user)  # 404 / 403 if not visible
        label_clause = " OR ".join(f"o:{l}" for l in labels) + f" OR o.id = $center"
        result = session.run(
            f"""
            MATCH (c:Entity {{id: $center}})
            MATCH p = (c)-[rels*1..{depth}]-(o)
            WHERE ({label_clause}) AND all(r IN rels WHERE type(r) IN $rel_types)
            RETURN p
            """,
            center=center, rel_types=rel_types,
        )
        for record in result:
            path = record["p"]
            for node in path.nodes:
                entity = _node_from_driver(node)
                if entity["id"] not in nodes and _visible(entity["properties"], user):
                    nodes[entity["id"]] = entity
            for rel in path.relationships:
                if rel.type not in rel_types:
                    continue
                edge = _edge_from_driver(rel, counter)
                edges[edge["id"]] = edge
        # Drop edges whose endpoints were filtered out (hidden type or sensitivity)
        edges = {k: e for k, e in edges.items() if e["source"] in nodes and e["target"] in nodes}
    else:
        label_clause = " OR ".join(f"n:{l}" for l in labels)
        rows = session.run(
            f"""
            MATCH (n:Entity) WHERE {label_clause}
            WITH n, count {{ (n)--() }} AS degree
            ORDER BY degree DESC, n.id LIMIT $limit
            RETURN properties(n) AS props, labels(n) AS labels, degree
            """,
            limit=max(1, min(int(limit), 300)),
        ).data()
        for row in rows:
            entity = to_entity(row["props"], row["labels"], row["degree"])
            if _visible(entity["properties"], user):
                nodes[entity["id"]] = entity
        ids = list(nodes)
        # Return endpoints explicitly: a relationship hydrated without its nodes has no start/end node
        rows = session.run(
            "MATCH (a:Entity)-[r]->(b:Entity) "
            "WHERE a.id IN $ids AND b.id IN $ids AND type(r) IN $rel_types "
            "RETURN a.id AS s, b.id AS t, type(r) AS rtype, properties(r) AS rprops",
            ids=ids, rel_types=rel_types,
        ).data()
        for row in rows:
            edge = {
                "id": _edge_id(row["s"], row["rtype"], row["t"], counter),
                "source": row["s"],
                "target": row["t"],
                "type": row["rtype"],
                "properties": row["rprops"] or {},
            }
            edges[edge["id"]] = edge

    return {
        "nodes": list(nodes.values()),
        "edges": list(edges.values()),
        "center": center,
        "depth": depth,
        "labels": labels,
        "rel_types": rel_types,
    }


def get_neighbors(
    session: Session,
    entity_id: str,
    user: dict,
    rel_types: list[str] | None = None,
    labels: list[str] | None = None,
) -> dict:
    """Direct connections of one entity, grouped by outgoing / incoming."""
    rel_types = _check_rel_types(rel_types)
    labels = _check_labels(labels)
    center = get_entity(session, entity_id, user)
    label_clause = " OR ".join(f"o:{l}" for l in labels)
    rows = session.run(
        f"""
        MATCH (c:Entity {{id: $id}})
        MATCH (c)-[r]-(o:Entity)
        WHERE type(r) IN $rel_types AND ({label_clause})
        RETURN startNode(r).id AS s, type(r) AS rtype, properties(r) AS rprops,
               endNode(r).id AS t, o.id AS other,
               properties(o) AS props, labels(o) AS labels, count {{ (o)--() }} AS degree
        """,
        id=entity_id, rel_types=rel_types,
    ).data()
    outgoing, incoming = [], []
    counter: dict = {}
    for row in rows:
        other = to_entity(row["props"], row["labels"], row["degree"])
        if not _visible(other["properties"], user):
            continue
        entry = {"type": row["rtype"], "properties": row["rprops"], "entity": other}
        if row["s"] == entity_id:
            outgoing.append(entry)
        else:
            incoming.append(entry)
    outgoing.sort(key=lambda e: (e["type"], e["entity"]["name"]))
    incoming.sort(key=lambda e: (e["type"], e["entity"]["name"]))
    return {"entity": center, "outgoing": outgoing, "incoming": incoming,
            "total": len(outgoing) + len(incoming)}


def entity_degree_summary(session: Session, entity_id: str) -> dict:
    """Relationship counts of one entity grouped by type and direction."""
    rows = session.run(
        """
        MATCH (c:Entity {id: $id})
        OPTIONAL MATCH (c)-[r]-(o:Entity)
        RETURN type(r) AS type,
               sum(CASE WHEN startNode(r) = c THEN 1 ELSE 0 END) AS outgoing,
               sum(CASE WHEN endNode(r) = c THEN 1 ELSE 0 END) AS incoming,
               count(r) AS total
        """,
        id=entity_id,
    ).data()
    rows = [r for r in rows if r["type"]]
    return {
        "total": sum(r["total"] for r in rows),
        "by_type": sorted(rows, key=lambda r: -r["total"]),
    }


# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
def _path_to_result(path, user: dict) -> dict | None:
    nodes, edges = [], []
    for node in path.nodes:
        entity = _node_from_driver(node)
        if not _visible(entity["properties"], user):
            return None
        nodes.append(entity)
    for i, rel in enumerate(path.relationships):
        forward = rel.start_node["id"] == nodes[i]["id"]
        edges.append({
            "source": rel.start_node["id"],
            "target": rel.end_node["id"],
            "type": rel.type,
            "properties": dict(rel),
            "forward": forward,
        })
    return {"nodes": nodes, "edges": edges, "hops": len(path.relationships)}


def shortest_path(session: Session, user: dict, from_id: str, to_id: str,
                  rel_types: list[str] | None = None) -> dict:
    rel_types = _check_rel_types(rel_types)
    get_entity(session, from_id, user)
    get_entity(session, to_id, user)
    record = session.run(
        """
        MATCH (a:Entity {id: $from}), (b:Entity {id: $to})
        MATCH p = shortestPath((a)-[*..20]-(b))
        WHERE all(r IN relationships(p) WHERE type(r) IN $rel_types)
        RETURN p
        """,
        **{"from": from_id, "to": to_id, "rel_types": rel_types},
    ).single()
    if record is None:
        return {"found": False, "from": from_id, "to": to_id, "message": "No path exists between these entities."}
    result = _path_to_result(record["p"], user)
    if result is None:
        return {"found": False, "from": from_id, "to": to_id,
                "message": "A path exists but passes through a restricted record."}
    result.update({"found": True, "from": from_id, "to": to_id})
    return result


def all_shortest_paths(session: Session, user: dict, from_id: str, to_id: str,
                       rel_types: list[str] | None = None, limit: int = 5) -> dict:
    rel_types = _check_rel_types(rel_types)
    get_entity(session, from_id, user)
    get_entity(session, to_id, user)
    records = session.run(
        """
        MATCH (a:Entity {id: $from}), (b:Entity {id: $to})
        MATCH p = allShortestPaths((a)-[*..20]-(b))
        WHERE all(r IN relationships(p) WHERE type(r) IN $rel_types)
        RETURN p ORDER BY length(p) LIMIT $limit
        """,
        **{"from": from_id, "to": to_id, "rel_types": rel_types, "limit": limit},
    )  # iterate Records (not .data()) so each Path keeps its node/relationship objects
    paths = [r for r in (_path_to_result(rec["p"], user) for rec in records) if r]
    return {"found": bool(paths), "from": from_id, "to": to_id, "paths": paths,
            "count": len(paths)}


def shared_neighbors(session: Session, user: dict, a_id: str, b_id: str) -> dict:
    get_entity(session, a_id, user)
    get_entity(session, b_id, user)
    rows = session.run(
        """
        MATCH (a:Entity {id: $a})-[r1]-(x:Entity)-[r2]-(b:Entity {id: $b})
        WHERE x <> a AND x <> b
        RETURN x.id AS id, properties(x) AS props, labels(x) AS labels,
               collect(DISTINCT [type(r1), type(r2)]) AS link_types,
               count { (x)--() } AS degree
        """,
        a=a_id, b=b_id,
    ).data()
    shared = []
    for row in rows:
        entity = to_entity(row["props"], row["labels"], row["degree"])
        if _visible(entity["properties"], user):
            shared.append({
                **entity,
                "link_types": [{"from_a": t[0], "to_b": t[1]} for t in row["link_types"]],
            })
    shared.sort(key=lambda e: -e["degree"])
    return {"a": a_id, "b": b_id, "shared": shared, "count": len(shared)}


# ---------------------------------------------------------------------------
# Relationship CRUD
# ---------------------------------------------------------------------------
def _relationship_props(rel_type: str, data: dict) -> dict:
    allowed = REL_PROPERTIES[rel_type]
    props = {k: v for k, v in data.items() if v is not None}
    for key in props:
        if key not in allowed:
            raise AppError(400, "invalid_property", f"'{key}' is not a property of {rel_type}.")
    return props


def create_relationship(session: Session, user: dict, data: dict) -> dict:
    source = get_entity(session, data["source_id"], user)
    target = get_entity(session, data["target_id"], user)
    rel_type = data["type"]
    if not relationship_allowed(rel_type, source["label"], target["label"]):
        raise AppError(
            400, "invalid_relationship",
            f"{rel_type} cannot connect {source['label']} -> {target['label']}. "
            f"{RELATIONSHIP_TYPES[rel_type]['description']}",
        )
    if source["id"] == target["id"]:
        raise AppError(400, "invalid_relationship", "An entity cannot be linked to itself.")
    props = _relationship_props(rel_type, {k: v for k, v in data.items()
                                           if k not in ("source_id", "target_id", "type")})
    existing = session.run(
        f"MATCH (a:Entity {{id: $s}})-[r:{rel_type}]->(b:Entity {{id: $t}}) RETURN count(r) AS n",
        s=source["id"], t=target["id"],
    ).single()["n"]
    if existing:
        raise conflict(f"A {rel_type} relationship from {source['id']} to {target['id']} already exists.")
    props.setdefault("created_at", datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S"))
    props.setdefault("created_by", user["username"])
    props["rel_id"] = uuid.uuid4().hex[:12]
    session.run(
        f"MATCH (a:Entity {{id: $s}}), (b:Entity {{id: $t}}) "
        f"CREATE (a)-[r:{rel_type}]->(b) SET r += $props",
        s=source["id"], t=target["id"], props=props,
    ).consume()
    return {"source": source, "target": target, "type": rel_type, "properties": props,
            "id": f"{source['id']}|{rel_type}|{target['id']}|0"}


def delete_relationship(session: Session, user: dict, source_id: str, rel_type: str, target_id: str,
                        rel_id: str | None = None) -> dict:
    if rel_type not in RELATIONSHIP_TYPES:
        raise AppError(400, "invalid_relationship", f"Unknown relationship type '{rel_type}'.")
    get_entity(session, source_id, user)
    get_entity(session, target_id, user)
    match = f"MATCH (a:Entity {{id: $s}})-[r:{rel_type}]->(b:Entity {{id: $t}})"
    if rel_id:
        match += " WHERE r.rel_id = $rel_id"
    result = session.run(match + " DELETE r RETURN count(r) AS deleted",
                         s=source_id, t=target_id, rel_id=rel_id)
    deleted = result.single()["deleted"]
    if not deleted:
        raise not_found("Relationship", f"{source_id}-{rel_type}->{target_id}")
    return {"deleted": deleted, "source": source_id, "type": rel_type, "target": target_id}


def list_relationships(session: Session, entity_id: str, user: dict) -> list[dict]:
    """Every relationship of one entity as a flat list (used by the profile page)."""
    get_entity(session, entity_id, user)
    rows = session.run(
        """
        MATCH (c:Entity {id: $id})-[r]-(o:Entity)
        RETURN startNode(r).id AS s, endNode(r).id AS t, type(r) AS type,
               properties(r) AS props, r.rel_id AS rel_id,
               properties(o) AS props_o, labels(o) AS labels_o, count { (o)--() } AS degree
        ORDER BY type
        """,
        id=entity_id,
    ).data()
    result = []
    for row in rows:
        other = to_entity(row["props_o"], row["labels_o"], row["degree"])
        if not _visible(other["properties"], user):
            continue
        result.append({
            "direction": "outgoing" if row["s"] == entity_id else "incoming",
            "source": row["s"], "target": row["t"],
            "type": row["type"], "properties": row["props"], "rel_id": row["rel_id"],
            "other": other,
        })
    return result


def relationship_counts(session: Session) -> list[dict]:
    return session.run(
        "MATCH (a:Entity)-[r]->(b:Entity) RETURN type(r) AS type, count(*) AS count ORDER BY count DESC"
    ).data()


def schema_info() -> dict:
    """Static description of the graph model for the Settings / schema page."""
    return {
        "entity_types": [
            {"label": label, **meta} for label, meta in ENTITY_TYPES.items()
        ],
        "relationship_types": [
            {"type": t, **spec, "properties": sorted(REL_PROPERTIES[t])}
            for t, spec in RELATIONSHIP_TYPES.items()
        ],
    }
