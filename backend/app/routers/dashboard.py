"""Dashboard statistics and global search."""
from fastapi import APIRouter, Query

from app.core.deps import CurrentUser, SessionDep
from app.services import entity_service

router = APIRouter(tags=["dashboard"])


@router.get("/dashboard")
def dashboard(user: CurrentUser, session: SessionDep):
    return entity_service.dashboard_stats(session, user)


@router.get("/search")
def search(
    user: CurrentUser,
    session: SessionDep,
    q: str = Query("", max_length=100, description="Free text; may be empty when related_to is given"),
    labels: str | None = Query(None, description="Comma separated labels, e.g. Person,Organization"),
    related_to: str | None = Query(None, description="Only entities connected to this id"),
    rel_type: str | None = Query(None, description="Restrict the relationship-based search to one type"),
    limit: int = Query(25, ge=1, le=100),
):
    label_list = [l.strip() for l in labels.split(",")] if labels else None
    return entity_service.search_all(session, user, q, label_list, related_to, rel_type, limit)
