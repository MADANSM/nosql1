"""Pydantic request / response models.

Input validation happens here: every string is stripped and length-checked,
ids must follow the project's pattern (P-001, ORG-01, INC-2025-001 ...) and
controlled vocabularies (status, category ...) are enforced with Literal
types. Unknown fields are rejected instead of silently stored.
"""
from datetime import date as Date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.core.schema import (
    EVIDENCE_STATUSES, INCIDENT_CATEGORIES, INCIDENT_STATUSES, LOCATION_TYPES,
    ORG_STATUSES, ORG_TYPES, PERSON_STATUSES, SENSITIVITY_LEVELS,
)

PersonStatus = Literal["under_investigation", "person_of_interest", "witness", "cleared"]
Sensitivity = Literal["standard", "sensitive"]
IncidentStatus = Literal["open", "under_investigation", "closed"]
IncidentCategory = Literal[
    "Smuggling", "Drug Distribution", "Fraud", "Burglary", "Assault",
    "Forgery", "Money Laundering", "Handling Stolen Property", "Other",
]
OrgType = Literal[
    "criminal_network", "street_crew", "front_company", "fraud_ring",
    "burglary_crew", "community_organization", "other",
]
OrgStatus = Literal["active", "dormant", "dismantled"]
EvidenceStatus = Literal["in_custody", "under_analysis", "released", "archived"]
LocationType = Literal[
    "residence", "warehouse", "port", "public_market", "office_park", "shopping_arcade",
    "shop", "transit_station", "pier", "sports_facility", "community_center",
    "road_checkpoint", "office", "apartment_block", "other",
]
Role = Literal["admin", "investigator", "viewer"]

assert set(PersonStatus.__args__) <= set(PERSON_STATUSES)
assert set(IncidentCategory.__args__) <= set(INCIDENT_CATEGORIES)
assert set(IncidentStatus.__args__) <= set(INCIDENT_STATUSES)
assert set(OrgType.__args__) <= set(ORG_TYPES)
assert set(OrgStatus.__args__) <= set(ORG_STATUSES)
assert set(EvidenceStatus.__args__) <= set(EVIDENCE_STATUSES)
assert set(LocationType.__args__) <= set(LOCATION_TYPES)
assert set(Sensitivity.__args__) <= set(SENSITIVITY_LEVELS)


class Strict(BaseModel):
    """Base model: strip whitespace and refuse unknown fields."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


# ---------------------------------------------------------------------------
# Entities
# ---------------------------------------------------------------------------
class PersonCreate(Strict):
    id: str | None = Field(None, pattern=r"^P-\d{3,}$", description="Leave empty to auto-generate.")
    name: str = Field(min_length=1, max_length=100)
    aliases: list[str] = Field(default_factory=list, max_length=10)
    age: int | None = Field(None, ge=0, le=130)
    status: PersonStatus = "person_of_interest"
    sensitivity: Sensitivity = "standard"
    notes: str = Field("", max_length=2000)
    # Convenience: create LOCATED_AT / MEMBER_OF links in the same request.
    location_id: str | None = Field(None, pattern=r"^LOC-\d{2,}$")
    organization_id: str | None = Field(None, pattern=r"^ORG-\d{2,}$")
    organization_role: str | None = Field(None, max_length=60)


class PersonUpdate(Strict):
    name: str | None = Field(None, min_length=1, max_length=100)
    aliases: list[str] | None = Field(None, max_length=10)
    age: int | None = Field(None, ge=0, le=130)
    status: PersonStatus | None = None
    sensitivity: Sensitivity | None = None
    notes: str | None = Field(None, max_length=2000)


class OrganizationCreate(Strict):
    id: str | None = Field(None, pattern=r"^ORG-\d{2,}$")
    name: str = Field(min_length=1, max_length=100)
    org_type: OrgType = "other"
    status: OrgStatus = "active"
    notes: str = Field("", max_length=2000)
    location_id: str | None = Field(None, pattern=r"^LOC-\d{2,}$")


class OrganizationUpdate(Strict):
    name: str | None = Field(None, min_length=1, max_length=100)
    org_type: OrgType | None = None
    status: OrgStatus | None = None
    notes: str | None = Field(None, max_length=2000)


class LocationCreate(Strict):
    id: str | None = Field(None, pattern=r"^LOC-\d{2,}$")
    name: str = Field(min_length=1, max_length=100)
    address: str = Field("", max_length=200)
    district: str = Field(min_length=1, max_length=60)
    location_type: LocationType = "other"
    lat: float | None = Field(None, ge=-90, le=90)
    lng: float | None = Field(None, ge=-180, le=180)


class LocationUpdate(Strict):
    name: str | None = Field(None, min_length=1, max_length=100)
    address: str | None = Field(None, max_length=200)
    district: str | None = Field(None, min_length=1, max_length=60)
    location_type: LocationType | None = None
    lat: float | None = Field(None, ge=-90, le=90)
    lng: float | None = Field(None, ge=-180, le=180)


class VehicleCreate(Strict):
    id: str | None = Field(None, pattern=r"^VEH-\d{3,}$")
    plate: str = Field(min_length=1, max_length=20)
    make: str = Field("", max_length=50)
    model: str = Field("", max_length=50)
    year: int | None = Field(None, ge=1900, le=2100)
    color: str = Field("", max_length=30)
    vehicle_type: str = Field("", max_length=30)


class VehicleUpdate(Strict):
    plate: str | None = Field(None, min_length=1, max_length=20)
    make: str | None = Field(None, max_length=50)
    model: str | None = Field(None, max_length=50)
    year: int | None = Field(None, ge=1900, le=2100)
    color: str | None = Field(None, max_length=30)
    vehicle_type: str | None = Field(None, max_length=30)


class PhoneNumberCreate(Strict):
    id: str | None = Field(None, pattern=r"^PH-\d{3,}$")
    number: str = Field(min_length=3, max_length=30)
    carrier: str = Field("", max_length=60)
    phone_type: str = Field("mobile", max_length=30)


class PhoneNumberUpdate(Strict):
    number: str | None = Field(None, min_length=3, max_length=30)
    carrier: str | None = Field(None, max_length=60)
    phone_type: str | None = Field(None, max_length=30)


class EvidenceCreate(Strict):
    id: str | None = Field(None, pattern=r"^EV-\d{3,}$")
    evidence_type: str = Field(min_length=1, max_length=50)
    description: str = Field(min_length=1, max_length=2000)
    collected_on: Date | None = None
    status: EvidenceStatus = "in_custody"
    incident_id: str | None = Field(None, pattern=r"^INC-\d{4}-\d{3,}$")


class EvidenceUpdate(Strict):
    evidence_type: str | None = Field(None, min_length=1, max_length=50)
    description: str | None = Field(None, min_length=1, max_length=2000)
    collected_on: Date | None = None
    status: EvidenceStatus | None = None


class IncidentCreate(Strict):
    id: str | None = Field(None, pattern=r"^INC-\d{4}-\d{3}$")
    title: str = Field(min_length=1, max_length=150)
    category: IncidentCategory
    description: str = Field("", max_length=3000)
    date: Date
    status: IncidentStatus = "open"
    sensitivity: Sensitivity = "standard"
    notes: str = Field("", max_length=2000)
    location_id: str | None = Field(None, pattern=r"^LOC-\d{2,}$")


class IncidentUpdate(Strict):
    title: str | None = Field(None, min_length=1, max_length=150)
    category: IncidentCategory | None = None
    description: str | None = Field(None, max_length=3000)
    date: Date | None = None
    status: IncidentStatus | None = None
    sensitivity: Sensitivity | None = None
    notes: str | None = Field(None, max_length=2000)


# ---------------------------------------------------------------------------
# Relationships
# ---------------------------------------------------------------------------
class RelationshipCreate(Strict):
    source_id: str = Field(min_length=1, max_length=30)
    target_id: str = Field(min_length=1, max_length=30)
    type: Literal[
        "KNOWS", "MEMBER_OF", "ASSOCIATED_WITH", "INVOLVED_IN", "LOCATED_AT",
        "USED_VEHICLE", "CONNECTED_TO", "LINKED_TO_EVIDENCE",
    ]
    weight: int | None = Field(None, ge=1, le=10, description="KNOWS strength 1 (weak) - 10 (strong)")
    since: int | None = Field(None, ge=1900, le=2100)
    role: str | None = Field(None, max_length=60)
    notes: str | None = Field(None, max_length=500)
    call_count: int | None = Field(None, ge=0)
    period: str | None = Field(None, max_length=60)


# ---------------------------------------------------------------------------
# Authentication and user management
# ---------------------------------------------------------------------------
class LoginRequest(Strict):
    username: str = Field(min_length=1, max_length=60)
    password: str = Field(min_length=1, max_length=200)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in_minutes: int
    user: "UserOut"


class UserOut(BaseModel):
    username: str
    full_name: str
    role: Role
    is_active: bool
    created_at: str | None = None


class PasswordChange(Strict):
    current_password: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=8, max_length=200)


class UserCreate(Strict):
    username: str = Field(min_length=3, max_length=60, pattern=r"^[a-zA-Z0-9_.-]+$")
    full_name: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=8, max_length=200)
    role: Role = "viewer"


class UserUpdate(Strict):
    full_name: str | None = Field(None, min_length=1, max_length=100)
    role: Role | None = None
    is_active: bool | None = None
    password: str | None = Field(None, min_length=8, max_length=200)


# ---------------------------------------------------------------------------
# Reports
# ---------------------------------------------------------------------------
class ReportRequest(Strict):
    entity_id: str = Field(min_length=1, max_length=30)
    path_to: str | None = Field(None, description="Second entity id for a shortest-path section.")
    include_communities: bool = True
    include_graph: bool = True
    title: str | None = Field(None, max_length=150)
