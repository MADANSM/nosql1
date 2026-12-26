"""Authentication endpoints: login, current user, password change."""
import threading
import time
from collections import defaultdict, deque

from fastapi import APIRouter
from pydantic import ValidationError

from app.core.config import get_settings
from app.core.deps import CurrentUser, SessionDep
from app.core.exceptions import AppError
from app.core.security import create_access_token
from app.models.schemas import LoginRequest, PasswordChange, TokenResponse, UserOut
from app.services import audit_service, user_service

router = APIRouter(prefix="/auth", tags=["auth"])

# Very small in-memory rate limiter: 8 failed attempts per minute per username.
_lock = threading.Lock()
_failures: dict[str, deque] = defaultdict(deque)
WINDOW_SECONDS = 60
MAX_FAILURES = 8


def _too_many(key: str) -> bool:
    now = time.time()
    with _lock:
        while _failures[key] and now - _failures[key][0] > WINDOW_SECONDS:
            _failures[key].popleft()
        return len(_failures[key]) >= MAX_FAILURES


def _record_failure(key: str) -> None:
    with _lock:
        _failures[key].append(time.time())


def _clear(key: str) -> None:
    with _lock:
        _failures[key].clear()


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, session: SessionDep):
    key = payload.username.lower()
    if _too_many(key):
        raise AppError(429, "too_many_attempts", "Too many failed attempts. Try again in a minute.")
    user = user_service.authenticate(session, payload.username, payload.password)
    if user is None:
        _record_failure(key)
        audit_service.record(session, payload.username, "login.failed")
        raise AppError(401, "invalid_credentials", "Incorrect username or password.")
    _clear(key)
    audit_service.record(session, user["username"], "login.success")
    token = create_access_token(user["username"], user["role"])
    return TokenResponse(
        access_token=token,
        expires_in_minutes=get_settings().jwt_expire_minutes,
        user=UserOut(**user),
    )


@router.get("/me", response_model=UserOut)
def me(user: CurrentUser, session: SessionDep):
    full = user_service.get_user(session, user["username"])
    return UserOut(**full)


@router.post("/change-password")
def change_password(payload: PasswordChange, user: CurrentUser, session: SessionDep):
    user_service.change_password(session, user["username"], payload.current_password, payload.new_password)
    audit_service.record(session, user["username"], "password.change")
    return {"message": "Password updated."}
