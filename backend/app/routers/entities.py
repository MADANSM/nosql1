"""Generic CRUD router for the seven entity types.

One factory builds the same endpoints for every label:
    GET    /api/{plural}                 list + search + filters + paging
    GET    /api/{plural}/{id}            one record (404 / 403 handled)
    POST   /api/{plural}                 create (investigator or admin)
    PATCH  /api/{plural}/{id}            partial update
    DELETE /api/{plural}/{id}            delete with all relationships
"""
from datetime import date

from fastapi import APIRouter, Request
from pydantic import BaseModel

from app.core.deps import CurrentUser, SessionDep, WriteUser
from app.core.exceptions import AppError
from app.core.schema import (
    EVIDENCE_STATUSES, INCIDENT_CATEGORIES, INCIDENT_STATUSES, LOCATION_TYPES,
    ORG_STATUSES, ORG_TYPES, PERSON_STATUSES, SENSITIVITY_LEVELS,
)
from app.models import schemas
from app.services import audit_service, entity_service
from app.services.entity_service import FILTERS

# Values accepted by each filter (unknown values -> 422 instead of empty results)
FILTER_VOCAB = {
    "Person": {"status": PERSON_STATUSES, "sensitivity": SENSITIVITY_LEVELS},
    "Organization": {"org_type": ORG_TYPES, "status": ORG_STATUSES},
    "Incident": {"category": INCIDENT_CATEGORIES, "status": INCIDENT_STATUSES, "sensitivity": SENSITIVITY_LEVELS},
    "Location": {"location_type": LOCATION_TYPES},
    "Evidence": {"status": EVIDENCE_STATUSES},
}


def parse_filters(label: str, params) -> dict:
    filters = {}
    for key in FILTERS[label]:
        if key not in params:
            continue
        value = params[key]
        if key in ("date_from", "date_to"):
            try:
                value = date.fromisoformat(value).isoformat()
            except ValueError as exc:
                raise AppError(422, "validation_error", f"{key} must be a date like 2026-01-31.") from exc
        allowed = FILTER_VOCAB.get(label, {}).get(key)
        if allowed and value not in allowed:
            raise AppError(422, "validation_error", f"{key} must be one of: {', '.join(allowed)}.")
        filters[key] = value
    return filters


def build_entity_router(label: str, path: str, create_model: type[BaseModel], update_model: type[BaseModel],
                        write_log: str) -> APIRouter:
    router = APIRouter(prefix=f"/{path}", tags=[label])

    @router.get("")
    def list_records(
        request: Request,
        user: CurrentUser,
        session: SessionDep,
        search: str | None = None,
        page: int = 1,
        page_size: int = 20,
        sort: str | None = None,
    ):
        if sort not in (None, "name", "degree", "recent"):
            raise AppError(422, "validation_error", "sort must be name, degree or recent.")
        return entity_service.list_entities(
            session, label, user, search=search, filters=parse_filters(label, request.query_params),
            page=max(1, page), page_size=max(1, min(page_size, 100)), sort=sort,
        )

    @router.get("/{entity_id}")
    def get_record(entity_id: str, user: CurrentUser, session: SessionDep):
        entity = entity_service.get_entity(session, entity_id, user)
        if entity["label"] != label:
            raise AppError(404, "not_found", f"{label} '{entity_id}' was not found.")
        if entity["properties"].get("sensitivity") == "sensitive":
            audit_service.record(session, user["username"], "sensitive.view", label, entity_id)
        return entity

    @router.post("", status_code=201)
    def create_record(payload: create_model, user: WriteUser, session: SessionDep):
        entity = entity_service.create_entity(session, label, payload.model_dump(mode="json"), user)
        audit_service.record(session, user["username"], f"{write_log}.create", label, entity["id"],
                             entity["name"])
        return entity

    @router.patch("/{entity_id}")
    def update_record(entity_id: str, payload: update_model, user: WriteUser, session: SessionDep):
        changes = payload.model_dump(exclude_unset=True, mode="json")
        _check_label(session, entity_id, label, user)
        entity = entity_service.update_entity(session, entity_id, changes, user)
        audit_service.record(session, user["username"], f"{write_log}.update", label, entity_id,
                             ", ".join(changes.keys()))
        return entity

    @router.delete("/{entity_id}")
    def delete_record(entity_id: str, user: WriteUser, session: SessionDep):
        entity = _check_label(session, entity_id, label, user)
        entity_service.delete_entity(session, entity_id, user)
        audit_service.record(session, user["username"], f"{write_log}.delete", label, entity_id, entity["name"])
        return {"deleted": entity["id"], "name": entity["name"]}

    return router


def _check_label(session, entity_id: str, label: str, user: dict) -> dict:
    entity = entity_service.get_entity(session, entity_id, user)
    if entity["label"] != label:
        raise AppError(404, "not_found", f"{label} '{entity_id}' was not found.")
    return entity


persons = build_entity_router("Person", "persons", schemas.PersonCreate, schemas.PersonUpdate, "entity")
organizations = build_entity_router("Organization", "organizations", schemas.OrganizationCreate,
                                    schemas.OrganizationUpdate, "entity")
locations = build_entity_router("Location", "locations", schemas.LocationCreate, schemas.LocationUpdate, "entity")
vehicles = build_entity_router("Vehicle", "vehicles", schemas.VehicleCreate, schemas.VehicleUpdate, "entity")
phone_numbers = build_entity_router("PhoneNumber", "phone-numbers", schemas.PhoneNumberCreate,
                                    schemas.PhoneNumberUpdate, "entity")
evidence = build_entity_router("Evidence", "evidence", schemas.EvidenceCreate, schemas.EvidenceUpdate, "entity")
incidents = build_entity_router("Incident", "incidents", schemas.IncidentCreate, schemas.IncidentUpdate, "entity")

ALL_ENTITY_ROUTERS = [persons, organizations, locations, vehicles, phone_numbers, evidence, incidents]
