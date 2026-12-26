"""User accounts: lookup, authentication, seeding and management."""
from datetime import datetime, timezone

from neo4j import Session

from app.core.config import get_settings
from app.core.exceptions import AppError, conflict, not_found
from app.core.security import hash_password, verify_password

USER_FIELDS = "u.username AS username, u.full_name AS full_name, u.role AS role, u.is_active AS is_active, u.created_at AS created_at"


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")


def get_user(session: Session, username: str) -> dict | None:
    row = session.run(f"MATCH (u:User {{username: $username}}) RETURN {USER_FIELDS}", username=username).single()
    return row.data() if row else None


def authenticate(session: Session, username: str, password: str) -> dict | None:
    row = session.run(
        "MATCH (u:User {username: $username}) RETURN u.password_hash AS hash, " + USER_FIELDS,
        username=username,
    ).single()
    if row is None:
        # Burn the same time as a real check so timing does not reveal usernames.
        verify_password(password, hash_password("dummy"))
        return None
    if not verify_password(password, row["hash"]) or not row["is_active"]:
        return None
    return row.data()


def _create(session: Session, username: str, full_name: str, role: str, password: str) -> None:
    session.run(
        """
        MERGE (u:User {username: $username})
        SET u.full_name = $full_name, u.role = $role,
            u.password_hash = $hash, u.is_active = true, u.created_at = $created,
            u.updated_at = $created
        """,
        username=username, full_name=full_name, role=role,
        hash=hash_password(password), created=_now(),
    ).consume()


def ensure_default_users(session: Session) -> list[str]:
    """Create the three demo accounts (admin / investigator / viewer) if missing."""
    settings = get_settings()
    created = []
    for username, password, role, full_name in [
        (settings.admin_username, settings.admin_password, "admin", "System Administrator"),
        (settings.investigator_username, settings.investigator_password, "investigator", "Demo Investigator"),
        (settings.viewer_username, settings.viewer_password, "viewer", "Demo Viewer (read-only)"),
    ]:
        if get_user(session, username) is None:
            _create(session, username, full_name, role, password)
            created.append(username)
    return created


def create_user(session: Session, data: dict) -> dict:
    if get_user(session, data["username"]) is not None:
        raise conflict(f"Username '{data['username']}' already exists.")
    _create(session, data["username"], data["full_name"], data["role"], data["password"])
    return get_user(session, data["username"])


def list_users(session: Session) -> list[dict]:
    return session.run(f"MATCH (u:User) RETURN {USER_FIELDS} ORDER BY u.username").data()


def update_user(session: Session, username: str, data: dict) -> dict:
    if get_user(session, username) is None:
        raise not_found("User", username)
    assignments = ["u.updated_at = $now"]
    params: dict = {"username": username, "now": _now()}
    for key in ("full_name", "role", "is_active"):
        if key in data:
            assignments.append(f"u.{key} = ${key}")
            params[key] = data[key]
    if data.get("password"):
        assignments.append("u.password_hash = $hash")
        params["hash"] = hash_password(data["password"])
    session.run(f"MATCH (u:User {{username: $username}}) SET {', '.join(assignments)}", **params).consume()
    return get_user(session, username)


def change_password(session: Session, username: str, current_password: str, new_password: str) -> None:
    row = session.run("MATCH (u:User {username: $u}) RETURN u.password_hash AS hash", u=username).single()
    if row is None or not verify_password(current_password, row["hash"]):
        raise AppError(400, "invalid_password", "The current password is not correct.")
    session.run(
        "MATCH (u:User {username: $u}) SET u.password_hash = $hash, u.updated_at = $now",
        u=username, hash=hash_password(new_password), now=_now(),
    ).consume()


def prevent_last_admin(session: Session, username: str, new_role: str | None, new_active: bool | None) -> None:
    """Never allow the last active admin to be demoted or deactivated."""
    user = get_user(session, username)
    if user is None or user["role"] != "admin":
        return
    removes_admin = (new_role is not None and new_role != "admin") or (new_active is False)
    if not removes_admin:
        return
    admins = session.run(
        "MATCH (u:User) WHERE u.role = 'admin' AND u.is_active = true RETURN count(u) AS n"
    ).single()["n"]
    if admins <= 1:
        raise AppError(400, "last_admin", "You cannot remove or deactivate the only active administrator.")
