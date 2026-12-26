"""Graph endpoints for the Relationship Explorer and relationship CRUD."""
from fastapi import APIRouter, Query

from app.core.deps import CurrentUser, SessionDep, WriteUser
from app.models.schemas import RelationshipCreate
from app.services import audit_service, graph_service

router = APIRouter(prefix="/graph", tags=["graph"])


def _csv(value: str | None) -> list[str] | None:
    return [v.strip() for v in value.split(",") if v.strip()] if value else None


@router.get("")
def graph(
    user: CurrentUser,
    session: SessionDep,
    labels: str | None = Query(None, description="Comma separated entity labels"),
    rel_types: str | None = Query(None, description="Comma separated relationship types"),
    limit: int = Query(60, ge=1, le=300),
    center: str | None = Query(None, description="Focus on this entity's ego network"),
    depth: int = Query(1, ge=1, le=3),
):
    return graph_service.get_graph(session, user, _csv(labels), _csv(rel_types), limit, center, depth)


@router.get("/neighbors/{entity_id}")
def neighbors(
    entity_id: str,
    user: CurrentUser,
    session: SessionDep,
    rel_types: str | None = None,
    labels: str | None = None,
):
    result = graph_service.get_neighbors(session, entity_id, user, _csv(rel_types), _csv(labels))
    if result["entity"]["properties"].get("sensitivity") == "sensitive":
        audit_service.record(session, user["username"], "sensitive.view", result["entity"]["label"], entity_id)
    result["degree_summary"] = graph_service.entity_degree_summary(session, entity_id)
    return result


@router.get("/shortest-path")
def shortest_path(
    user: CurrentUser,
    session: SessionDep,
    from_id: str = Query(..., alias="from"),
    to_id: str = Query(..., alias="to"),
    rel_types: str | None = None,
):
    return graph_service.shortest_path(session, user, from_id, to_id, _csv(rel_types))


@router.get("/shortest-paths")
def shortest_paths(
    user: CurrentUser,
    session: SessionDep,
    from_id: str = Query(..., alias="from"),
    to_id: str = Query(..., alias="to"),
    rel_types: str | None = None,
    limit: int = Query(5, ge=1, le=10),
):
    return graph_service.all_shortest_paths(session, user, from_id, to_id, _csv(rel_types), limit)


@router.get("/shared-neighbors")
def shared_neighbors(
    user: CurrentUser,
    session: SessionDep,
    a: str = Query(...),
    b: str = Query(...),
):
    return graph_service.shared_neighbors(session, user, a, b)


@router.get("/relationships/{entity_id}")
def relationships_of(entity_id: str, user: CurrentUser, session: SessionDep):
    return graph_service.list_relationships(session, entity_id, user)


@router.post("/relationships", status_code=201)
def create_relationship(payload: RelationshipCreate, user: WriteUser, session: SessionDep):
    rel = graph_service.create_relationship(session, user, payload.model_dump())
    audit_service.record(session, user["username"], "relationship.create", rel["type"],
                         f"{rel['source']['id']}->{rel['target']['id']}")
    return rel


@router.delete("/relationships")
def delete_relationship(
    user: WriteUser,
    session: SessionDep,
    source: str = Query(...),
    type: str = Query(...),
    target: str = Query(...),
    rel_id: str | None = None,
):
    result = graph_service.delete_relationship(session, user, source, type, target, rel_id)
    audit_service.record(session, user["username"], "relationship.delete", type,
                         f"{source}->{target}")
    return result
