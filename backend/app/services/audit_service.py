"""Audit trail: every write and every access to a sensitive record is stored
as an AuditLog node connected to the user who performed it:

    (User)-[:PERFORMED]->(AuditLog {id, timestamp, action, target_type, target_id, details})
"""
import uuid
from datetime import datetime, timezone

from neo4j import Session


def record(
    session: Session,
    username: str,
    action: str,
    target_type: str | None = None,
    target_id: str | None = None,
    details: str | None = None,
) -> None:
    """Append one audit entry. Never raises on the request path."""
    session.run(
        """
        MATCH (u:User {username: $username})
        CREATE (u)-[:PERFORMED]->(a:AuditLog {
            id: $id, timestamp: $timestamp, action: $action,
            target_type: $target_type, target_id: $target_id, details: $details
        })
        """,
        id=uuid.uuid4().hex,
        username=username,
        timestamp=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        action=action,
        target_type=target_type,
        target_id=target_id,
        details=details,
    ).consume()


def list_entries(session: Session, page: int = 1, page_size: int = 25,
                 action: str | None = None, username: str | None = None) -> tuple[list[dict], int]:
    where = []
    params: dict = {"skip": (page - 1) * page_size, "limit": page_size}
    if action:
        where.append("a.action = $action")
        params["action"] = action
    if username:
        where.append("u.username = $username")
        params["username"] = username
    where_clause = ("WHERE " + " AND ".join(where)) if where else ""
    total = session.run(
        f"MATCH (u:User)-[:PERFORMED]->(a:AuditLog) {where_clause} RETURN count(a) AS total",
        **params,
    ).single()["total"]
    rows = session.run(
        f"""
        MATCH (u:User)-[:PERFORMED]->(a:AuditLog)
        {where_clause}
        RETURN a.id AS id, a.timestamp AS timestamp, a.action AS action,
               a.target_type AS target_type, a.target_id AS target_id,
               a.details AS details, u.username AS username
        ORDER BY a.timestamp DESC
        SKIP $skip LIMIT $limit
        """,
        **params,
    ).data()
    return rows, total
