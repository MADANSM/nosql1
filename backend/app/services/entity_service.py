"""Entity CRUD, listing, search and dashboard statistics (all Neo4j)."""
from datetime import date, datetime, timezone

from neo4j import Session

from app.core.exceptions import AppError, not_found
from app.core.schema import ENTITY_LABELS, ENTITY_TYPES

# Property used as the display name for each label
NAME_PROPERTY = {
    "Person": "name",
    "Organization": "name",
    "Incident": "title",
    "Location": "name",
    "Vehicle": "plate",
    "PhoneNumber": "number",
    "Evidence": "description",
}

# Which properties are searched by the free-text box
SEARCH_PROPERTIES = {
    "Person": ["name", "notes"],
    "Organization": ["name", "notes"],
    "Incident": ["title", "description", "notes"],
    "Location": ["name", "address", "district"],
    "Vehicle": ["plate", "make", "model", "color"],
    "PhoneNumber": ["number", "carrier"],
    "Evidence": ["description", "evidence_type"],
}

# Allowed list filters per label: query param -> Cypher condition
FILTERS = {
    "Person": {"status": "n.status = $status", "sensitivity": "n.sensitivity = $sensitivity"},
    "Organization": {"org_type": "n.org_type = $org_type", "status": "n.status = $status"},
    "Incident": {
        "category": "n.category = $category",
        "status": "n.status = $status",
        "date_from": "n.date >= $date_from",
        "date_to": "n.date <= $date_to",
        "sensitivity": "n.sensitivity = $sensitivity",
    },
    "Location": {"district": "toLower(n.district) = toLower($district)", "location_type": "n.location_type = $location_type"},
    "Vehicle": {"vehicle_type": "n.vehicle_type = $vehicle_type"},
    "PhoneNumber": {"phone_type": "n.phone_type = $phone_type"},
    "Evidence": {"status": "n.status = $status", "evidence_type": "n.evidence_type = $evidence_type"},
}

SORT_DEFAULT = {
    "Person": "n.name",
    "Organization": "n.name",
    "Incident": "n.date DESC",
    "Location": "n.name",
    "Vehicle": "n.plate",
    "PhoneNumber": "n.number",
    "Evidence": "n.collected_on DESC",
}


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")


def _label(label: str) -> str:
    """Whitelist check before a label is placed into a Cypher string."""
    if label not in ENTITY_LABELS:
        raise AppError(400, "invalid_label", f"Unknown entity type '{label}'.")
    return label


def to_entity(props: dict, labels: list[str], degree: int = 0) -> dict:
    label = next((l for l in labels if l != "Entity"), None)
    if label is None:
        label = next((l for l in labels if l in ENTITY_TYPES), "Unknown")
    raw_name = props.get(NAME_PROPERTY.get(label, "name"), "")
    name = (raw_name or props.get("id", ""))
    if len(str(name)) > 80:
        name = str(name)[:77] + "..."
    return {
        "id": props.get("id"),
        "label": label,
        "name": name,
        "properties": props,
        "degree": degree,
    }


def _row_query() -> str:
    # degree = number of relationships (any direction) attached to the node
    return (
        "properties(n) AS props, labels(n) AS labels, "
        "count { (n)--() } AS degree"
    )


def _viewer_clause(user: dict) -> str:
    if user["role"] == "viewer":
        return " AND coalesce(n.sensitivity, 'standard') <> 'sensitive'"
    return ""


def list_entities(
    session: Session,
    label: str,
    user: dict,
    search: str | None = None,
    filters: dict | None = None,
    page: int = 1,
    page_size: int = 20,
    sort: str | None = None,
) -> dict:
    label = _label(label)
    filters = filters or {}
    where = []
    params: dict = {"skip": (page - 1) * page_size, "limit": page_size}
    if search:
        search = search.strip()
        conditions = [f"toLower(coalesce(n.{p}, '')) CONTAINS toLower($search)" for p in SEARCH_PROPERTIES[label]]
        if label == "Person":
            conditions.append("any(a IN coalesce(n.aliases, []) WHERE toLower(a) CONTAINS toLower($search))")
        conditions.append("toLower(n.id) CONTAINS toLower($search)")
        where.append("(" + " OR ".join(conditions) + ")")
        params["search"] = search
    for key, value in filters.items():
        condition = FILTERS[label].get(key)
        if condition and value not in (None, ""):
            where.append(condition)
            params[key] = value if not isinstance(value, date) else value.isoformat()
    where.append("true" + _viewer_clause(user))
    where_clause = "WHERE " + " AND ".join(where)

    order = SORT_DEFAULT[label]
    if sort == "degree":
        order = "degree DESC, n.id"
    elif sort == "recent":
        order = "coalesce(n.created_at, '') DESC, n.id"
    elif sort == "name":
        name_prop = NAME_PROPERTY[label]
        order = f"n.{name_prop}"

    total = session.run(
        f"MATCH (n:Entity:{label}) {where_clause} RETURN count(n) AS total", **params
    ).single()["total"]
    rows = session.run(
        f"""
        MATCH (n:Entity:{label})
        {where_clause}
        RETURN n.id AS id, {_row_query()}
        ORDER BY {order}
        SKIP $skip LIMIT $limit
        """,
        **params,
    ).data()
    items = [to_entity(r["props"], r["labels"], r["degree"]) for r in rows]
    return {"items": items, "total": total, "page": page, "page_size": page_size, "label": label}


def get_entity(session: Session, entity_id: str, user: dict | None = None) -> dict:
    row = session.run(
        f"MATCH (n:Entity {{id: $id}}) RETURN {_row_query()}", id=entity_id
    ).single()
    if row is None:
        raise not_found("Record", entity_id)
    entity = to_entity(row["props"], row["labels"], row["degree"])
    if user is not None and entity["properties"].get("sensitivity") == "sensitive" and user["role"] == "viewer":
        raise AppError(403, "forbidden", "This record is restricted to investigators and administrators.")
    return entity


def next_id(session: Session, label: str) -> str:
    """Generate the next free id for a label (P-025, ORG-07, INC-2026-015 ...)."""
    prefix = ENTITY_TYPES[label]["id_prefix"]
    if label == "Incident":
        year = datetime.now().year
        row = session.run(
            "MATCH (n:Incident) WHERE n.id STARTS WITH $prefix "
            "RETURN toInteger(split(n.id, '-')[2]) AS num ORDER BY num DESC LIMIT 1",
            prefix=f"INC-{year}-",
        ).single()
        return f"INC-{year}-{(row['num'] or 0) + 1:03d}"
    width = 2 if label in ("Organization", "Location") else 3
    row = session.run(
        "MATCH (n:Entity) WHERE n.id STARTS WITH $prefix "
        "RETURN toInteger(substring(n.id, size($prefix), 10)) AS num ORDER BY num DESC LIMIT 1",
        prefix=f"{prefix}-",
    ).single()
    return f"{prefix}-{(row['num'] or 0) + 1:0{width}d}"


def create_entity(session: Session, label: str, data: dict, user: dict) -> dict:
    label = _label(label)
    props = dict(data)
    entity_id = props.pop("id", None) or next_id(session, label)
    convenience = {
        "location_id": ("LOCATED_AT", "Location", "resides at"),
        "organization_id": ("MEMBER_OF", "Organization", "member"),
        "incident_id": ("LINKED_TO_EVIDENCE", "Incident", "related to"),
    }
    links = [(k, props.pop(k)) for k in list(convenience) if props.get(k)]

    props.setdefault("created_at", now_iso())
    props["fictional"] = True
    props["data_source"] = "synthetic"
    props["created_by"] = user["username"]
    try:
        row = session.run(
            f"""
            CREATE (n:Entity:{label} $props)
            RETURN {_row_query()}
            """,
            props={"id": entity_id, **props},
        ).single()
    except Exception as exc:  # ConstraintError is translated by the handler
        raise exc
    for key, target_id in links:
        rel_type, target_label, role = convenience[key]
        if key == "incident_id":
            # evidence -> incident uses LINKED_TO_EVIDENCE in the other direction
            session.run(
                "MATCH (i:Incident {id: $t}), (e:Evidence {id: $s}) "
                "MERGE (i)-[r:LINKED_TO_EVIDENCE]->(e) SET r.role = 'documented in'",
                t=target_id, s=entity_id,
            ).consume()
        else:
            session.run(
                f"MATCH (n:Entity {{id: $s}}), (t:{target_label} {{id: $t}}) "
                f"MERGE (n)-[r:{rel_type}]->(t) SET r.role = $role",
                s=entity_id, t=target_id, role=role,
            ).consume()
    return to_entity(row["props"], row["labels"], row["degree"])


def update_entity(session: Session, entity_id: str, changes: dict, user: dict) -> dict:
    existing = get_entity(session, entity_id, user)
    if not changes:
        return existing
    assignments = ", ".join(f"n.{key} = ${key}" for key in changes)
    row = session.run(
        f"MATCH (n:Entity {{id: $id}}) SET {assignments}, n.updated_at = $now RETURN {_row_query()}",
        id=entity_id, now=now_iso(), **changes,
    ).single()
    return to_entity(row["props"], row["labels"], row["degree"])


def delete_entity(session: Session, entity_id: str, user: dict) -> dict:
    existing = get_entity(session, entity_id, user)
    session.run("MATCH (n:Entity {id: $id}) DETACH DELETE n", id=entity_id).consume()
    return existing


# ---------------------------------------------------------------------------
# Search
# ---------------------------------------------------------------------------
def search_all(
    session: Session,
    user: dict,
    q: str,
    labels: list[str] | None = None,
    related_to: str | None = None,
    rel_type: str | None = None,
    limit: int = 25,
) -> dict:
    """Free-text search over ids, names, aliases, plates, numbers, descriptions.

    `related_to` + `rel_type` add a relationship-based search: only entities
    connected to that entity through that relationship type are returned.
    """
    q = q.strip()
    where = []
    if q:
        text_match = [
            "toLower(n.id) CONTAINS toLower($q)",
            "toLower(coalesce(n.name, '')) CONTAINS toLower($q)",
            "toLower(coalesce(n.title, '')) CONTAINS toLower($q)",
            "toLower(coalesce(n.plate, '')) CONTAINS toLower($q)",
            "toLower(coalesce(n.number, '')) CONTAINS toLower($q)",
            "toLower(coalesce(n.description, '')) CONTAINS toLower($q)",
            "any(a IN coalesce(n.aliases, []) WHERE toLower(a) CONTAINS toLower($q))",
        ]
        where.append("(" + " OR ".join(text_match) + ")")
    params: dict = {"q": q, "limit": limit}
    if labels:
        allowed = [l for l in labels if l in ENTITY_LABELS]
        if allowed:
            where.append("(" + " OR ".join(f"n:{l}" for l in allowed) + ")")
    if user["role"] == "viewer":
        where.append("coalesce(n.sensitivity, 'standard') <> 'sensitive'")
    if related_to:
        where.append("EXISTS { MATCH (n)-[l]-(x:Entity {id: $related_to}) WHERE $rel_type IS NULL OR type(l) = $rel_type }")
        params["related_to"] = related_to
        params["rel_type"] = rel_type
    rows = session.run(
        f"""
        MATCH (n:Entity)
        WHERE {" AND ".join(where)}
        RETURN n.id AS id, {_row_query()}
        ORDER BY degree DESC, n.id
        LIMIT $limit
        """,
        **params,
    ).data()
    items = [to_entity(r["props"], r["labels"], r["degree"]) for r in rows]
    return {"query": q, "items": items, "total": len(items)}


# ---------------------------------------------------------------------------
# Dashboard
# ---------------------------------------------------------------------------
def dashboard_stats(session: Session, user: dict) -> dict:
    viewer_filter = "WHERE coalesce(n.sensitivity, 'standard') <> 'sensitive'" if user["role"] == "viewer" else ""
    by_label = {
        r["label"]: r["count"]
        for r in session.run(
            f"MATCH (n:Entity) {viewer_filter} "
            "RETURN [x IN labels(n) WHERE x <> 'Entity'][0] AS label, count(*) AS count"
        ).data()
    }
    rel_rows = session.run(
        "MATCH (a:Entity)-[r]->(b:Entity) RETURN type(r) AS type, count(*) AS count ORDER BY count DESC"
    ).data()
    incident_status = session.run(
        "MATCH (i:Incident) RETURN i.status AS status, count(*) AS count ORDER BY count DESC"
    ).data()
    categories = session.run(
        "MATCH (i:Incident) RETURN i.category AS category, count(*) AS count ORDER BY count DESC"
    ).data()
    districts = session.run(
        """
        MATCH (l:Location)<-[r:LOCATED_AT]-(x:Entity)
        RETURN l.district AS district, count(DISTINCT x) AS entities, count(r) AS links,
               avg(l.lat) AS lat, avg(l.lng) AS lng, collect(DISTINCT l.name)[..3] AS examples
        ORDER BY entities DESC
        """
    ).data()
    recent = session.run(
        f"""
        MATCH (n:Entity) WHERE n.created_at IS NOT NULL {viewer_filter.replace('WHERE', 'AND')}
        RETURN n.id AS id, {_row_query()}
        ORDER BY n.created_at DESC LIMIT 8
        """
    ).data()
    connection = session.run(
        """
        MATCH (n:Entity)
        WITH n, count { (n)--() } AS degree
        RETURN count(n) AS nodes, avg(degree) AS avg_degree, max(degree) AS max_degree,
               sum(CASE WHEN degree = 0 THEN 1 ELSE 0 END) AS isolated
        """
    ).single()
    top_connected = session.run(
        f"""
        MATCH (n:Entity) {viewer_filter}
        WITH n, count {{ (n)--() }} AS degree, properties(n) AS props, labels(n) AS labels
        WHERE degree > 0
        RETURN n.id AS id, props, labels, degree
        ORDER BY degree DESC, n.id LIMIT 6
        """
    ).data()
    persons_by_status = session.run(
        "MATCH (p:Person) RETURN p.status AS status, count(*) AS count ORDER BY count DESC"
    ).data()
    return {
        "totals": {
            "entities": sum(by_label.values()),
            "persons": by_label.get("Person", 0),
            "organizations": by_label.get("Organization", 0),
            "incidents": by_label.get("Incident", 0),
            "locations": by_label.get("Location", 0),
            "vehicles": by_label.get("Vehicle", 0),
            "phone_numbers": by_label.get("PhoneNumber", 0),
            "evidence": by_label.get("Evidence", 0),
            "relationships": sum(r["count"] for r in rel_rows),
        },
        "by_label": [{"label": k, "count": v} for k, v in sorted(by_label.items(), key=lambda kv: -kv[1])],
        "relationship_types": rel_rows,
        "incident_statuses": incident_status,
        "incident_categories": categories,
        "persons_by_status": persons_by_status,
        "districts": districts,
        "recent": [to_entity(r["props"], r["labels"], r["degree"]) for r in recent],
        "connection": {
            "avg_degree": round(connection["avg_degree"] or 0, 2),
            "max_degree": connection["max_degree"] or 0,
            "isolated_nodes": connection["isolated"] or 0,
            "most_connected": [
                to_entity(r["props"], r["labels"], r["degree"]) for r in top_connected
            ],
        },
    }
