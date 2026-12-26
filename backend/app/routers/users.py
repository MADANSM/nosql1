"""User management (admin only) and the audit log."""
from fastapi import APIRouter, Query

from app.core.exceptions import AppError

from app.core.deps import AdminUser, SessionDep
from app.models.schemas import UserCreate, UserOut, UserUpdate
from app.services import audit_service, user_service

router = APIRouter(tags=["administration"])


@router.get("/users", response_model=list[UserOut])
def list_users(admin: AdminUser, session: SessionDep):
    return user_service.list_users(session)


@router.post("/users", response_model=UserOut, status_code=201)
def create_user(payload: UserCreate, admin: AdminUser, session: SessionDep):
    user = user_service.create_user(session, payload.model_dump())
    audit_service.record(session, admin["username"], "user.create", "User", user["username"], user["role"])
    return user


@router.patch("/users/{username}", response_model=UserOut)
def update_user(username: str, payload: UserUpdate, admin: AdminUser, session: SessionDep):
    changes = payload.model_dump(exclude_unset=True)
    user_service.prevent_last_admin(session, username, changes.get("role"), changes.get("is_active"))
    user = user_service.update_user(session, username, changes)
    audit_service.record(session, admin["username"], "user.update", "User", username,
                         ", ".join(k for k in changes if k != "password"))
    return user


@router.delete("/users/{username}")
def deactivate_user(username: str, admin: AdminUser, session: SessionDep):
    if username == admin["username"]:
        raise AppError(400, "self_deactivate", "You cannot deactivate your own account.")
    user_service.prevent_last_admin(session, username, None, False)
    user = user_service.update_user(session, username, {"is_active": False})
    audit_service.record(session, admin["username"], "user.deactivate", "User", username)
    return user


@router.get("/audit")
def audit_log(
    admin: AdminUser,
    session: SessionDep,
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    action: str | None = None,
    username: str | None = None,
):
    items, total = audit_service.list_entries(session, page, page_size, action, username)
    return {"items": items, "total": total, "page": page, "page_size": page_size}
