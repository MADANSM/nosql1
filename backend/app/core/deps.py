"""FastAPI dependencies: database session, current user and role checks."""
from collections.abc import Generator
from typing import Annotated

import jwt
from fastapi import Depends, Header
from neo4j import Session

from app.core import neo4j as db
from app.core.exceptions import AppError, forbidden
from app.core.security import decode_access_token


def get_session() -> Generator[Session, None, None]:
    with db.session() as s:
        yield s


SessionDep = Annotated[Session, Depends(get_session)]


def _unauthorized(message: str) -> AppError:
    return AppError(401, "unauthorized", message)


def get_current_user(
    session: SessionDep,
    authorization: Annotated[str | None, Header()] = None,
) -> dict:
    """Decode the bearer token and re-read the user so deactivation is immediate."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise _unauthorized("Sign in to continue.")
    token = authorization.split(" ", 1)[1].strip()
    try:
        payload = decode_access_token(token)
    except jwt.ExpiredSignatureError as exc:
        raise _unauthorized("Your session has expired. Please sign in again.") from exc
    except jwt.InvalidTokenError as exc:
        raise _unauthorized("Your session is invalid. Please sign in again.") from exc

    username = payload.get("sub")
    record = session.run(
        "MATCH (u:User {username: $username}) "
        "RETURN u.username AS username, u.role AS role, u.full_name AS full_name, "
        "u.is_active AS is_active",
        username=username,
    ).single()
    if record is None or not record["is_active"]:
        raise _unauthorized("This account is not active. Contact an administrator.")
    return {
        "username": record["username"],
        "role": record["role"],
        "full_name": record["full_name"],
    }


CurrentUser = Annotated[dict, Depends(get_current_user)]


def require_role(*roles: str):
    """Dependency factory: `Depends(require_role("admin", "investigator"))`."""

    def dependency(user: CurrentUser) -> dict:
        if user["role"] not in roles:
            raise forbidden("Your role does not allow this action.")
        return user

    return dependency


def can_write(user: dict) -> bool:
    return user["role"] in ("admin", "investigator")


def can_view_sensitive(user: dict) -> bool:
    return user["role"] in ("admin", "investigator")


def ensure_can_view(user: dict, properties: dict) -> None:
    """Block viewers from opening records marked as sensitive."""
    if properties.get("sensitivity") == "sensitive" and not can_view_sensitive(user):
        raise forbidden("This record is restricted to investigators and administrators.")


WriteUser = Annotated[dict, Depends(require_role("admin", "investigator"))]
AdminUser = Annotated[dict, Depends(require_role("admin"))]
