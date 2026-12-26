"""Network analytics endpoints (NetworkX by default, GDS when installed)."""
from fastapi import APIRouter, Query

from app.core.deps import CurrentUser, SessionDep
from app.services import analytics_service

router = APIRouter(prefix="/analytics", tags=["analytics"])


def _csv(value: str | None) -> list[str] | None:
    return [v.strip() for v in value.split(",") if v.strip()] if value else None


@router.get("/summary")
def summary(user: CurrentUser, session: SessionDep, labels: str | None = None, rel_types: str | None = None):
    return analytics_service.network_summary(session, user, _csv(labels), _csv(rel_types))


@router.get("/centrality")
def centrality(
    user: CurrentUser,
    session: SessionDep,
    metric: str = Query("degree", pattern="^(degree|betweenness|pagerank)$"),
    labels: str | None = None,
    rel_types: str | None = None,
    limit: int = Query(25, ge=1, le=200),
    engine: str | None = Query(None, pattern="^(networkx|gds)$"),
):
    return analytics_service.centrality(session, user, metric, _csv(labels), _csv(rel_types), limit, engine)


@router.get("/communities")
def communities(
    user: CurrentUser,
    session: SessionDep,
    labels: str | None = None,
    rel_types: str | None = None,
    engine: str | None = Query(None, pattern="^(networkx|gds)$"),
):
    return analytics_service.communities(session, user, _csv(labels), _csv(rel_types), engine)


@router.get("/strength/{entity_id}")
def strength(entity_id: str, user: CurrentUser, session: SessionDep):
    return analytics_service.relationship_strength(session, user, entity_id)


@router.get("/node/{entity_id}")
def node(entity_id: str, user: CurrentUser, session: SessionDep):
    return analytics_service.node_detail(session, user, entity_id)


@router.get("/paths")
def paths(
    user: CurrentUser,
    session: SessionDep,
    from_id: str = Query(..., alias="from"),
    to_id: str = Query(..., alias="to"),
    max_hops: int = Query(4, ge=1, le=5),
    limit: int = Query(10, ge=1, le=25),
    rel_types: str | None = None,
):
    return analytics_service.simple_paths(session, user, from_id, to_id, max_hops, limit, _csv(rel_types))


@router.get("/engines")
def engines(user: CurrentUser, session: SessionDep):
    return analytics_service.resolve_engine(session)
