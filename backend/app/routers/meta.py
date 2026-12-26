"""Static metadata for the front end: schema, vocabularies, engines, db info."""
from fastapi import APIRouter

from app.core.config import get_settings
from app.core.deps import CurrentUser, SessionDep
from app.core.schema import (
    ENTITY_TYPES, EVIDENCE_STATUSES, INCIDENT_CATEGORIES, INCIDENT_STATUSES,
    LOCATION_TYPES, ORG_STATUSES, ORG_TYPES, PERSON_STATUSES, RELATIONSHIP_TYPES,
    ROLE_DESCRIPTIONS, ROLES, SENSITIVITY_LEVELS,
)
from app.services import analytics_service, graph_service

router = APIRouter(prefix="/meta", tags=["meta"])


@router.get("/schema")
def meta(user: CurrentUser, session: SessionDep):
    engine = analytics_service.resolve_engine(session)
    db = session.run(
        "MATCH (n:Entity) WITH count(n) AS entities "
        "MATCH ()-[r]->() WHERE NOT type(r) IN ['PERFORMED', 'GENERATED'] "
        "RETURN entities, count(r) AS relationships"
    ).single()
    return {
        "entity_types": graph_service.schema_info()["entity_types"],
        "relationship_types": graph_service.schema_info()["relationship_types"],
        "vocabularies": {
            "person_statuses": PERSON_STATUSES,
            "sensitivity_levels": SENSITIVITY_LEVELS,
            "incident_statuses": INCIDENT_STATUSES,
            "incident_categories": INCIDENT_CATEGORIES,
            "org_types": ORG_TYPES,
            "org_statuses": ORG_STATUSES,
            "evidence_statuses": EVIDENCE_STATUSES,
            "location_types": LOCATION_TYPES,
            "roles": ROLES,
            "role_descriptions": ROLE_DESCRIPTIONS,
        },
        "engines": engine,
        "database": {"entities": db["entities"], "relationships": db["relationships"],
                     "uri": get_settings().neo4j_uri, "name": get_settings().neo4j_database},
        "disclaimer": analytics_service.DISCLAIMER,
    }


@router.get("/engines")
def engines(user: CurrentUser, session: SessionDep):
    return analytics_service.resolve_engine(session)


@router.get("/relationship-types")
def relationship_types(user: CurrentUser):
    return [{"type": t, **spec} for t, spec in RELATIONSHIP_TYPES.items()]


@router.get("/entity-types")
def entity_types(user: CurrentUser):
    return [{"label": l, **m} for l, m in ENTITY_TYPES.items()]
