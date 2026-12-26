"""Graph schema constants shared by the whole backend.

Keeping the labels, relationship types and allowed vocabularies in one place
means every part of the API validates user input against the same whitelist.
Cypher does not accept labels or relationship types as query parameters, so
any label/type placed into a query string MUST come from these sets.
"""

# Entity type -> (plural used in API paths, id prefix, display colour)
ENTITY_TYPES = {
    "Person": {"plural": "persons", "id_prefix": "P", "color": "#3b82f6", "display": "Person"},
    "Organization": {"plural": "organizations", "id_prefix": "ORG", "color": "#a855f7", "display": "Organization"},
    "Incident": {"plural": "incidents", "id_prefix": "INC", "color": "#ef4444", "display": "Incident"},
    "Location": {"plural": "locations", "id_prefix": "LOC", "color": "#22c55e", "display": "Location"},
    "Vehicle": {"plural": "vehicles", "id_prefix": "VEH", "color": "#f59e0b", "display": "Vehicle"},
    "PhoneNumber": {"plural": "phone-numbers", "id_prefix": "PH", "color": "#06b6d4", "display": "Phone Number"},
    "Evidence": {"plural": "evidence", "id_prefix": "EV", "color": "#f472b6", "display": "Evidence"},
}
ENTITY_LABELS = list(ENTITY_TYPES)

# Base label shared by all entity nodes (see database/schema.cypher)
BASE_LABEL = "Entity"

# Relationship type -> which labels it may connect (enforced by the API)
RELATIONSHIP_TYPES = {
    "KNOWS": {
        "from": ["Person"], "to": ["Person"],
        "description": "A documented personal acquaintance between two people.",
    },
    "MEMBER_OF": {
        "from": ["Person"], "to": ["Organization"],
        "description": "The person is a documented member, leader or associate of the organization.",
    },
    "ASSOCIATED_WITH": {
        "from": ["Person", "Organization"], "to": ["Person", "Organization"],
        "description": "A documented affiliation that is weaker than membership (contact, front company, ally).",
    },
    "INVOLVED_IN": {
        "from": ["Person", "Organization"], "to": ["Incident"],
        "description": "The person or organization has a documented role in the incident (organizer, courier, witness...).",
    },
    "LOCATED_AT": {
        "from": ["Person", "Organization", "Incident", "Evidence"], "to": ["Location"],
        "description": "The entity resides at, is based at, happened at or was collected at the location.",
    },
    "USED_VEHICLE": {
        "from": ["Person", "Organization"], "to": ["Vehicle"],
        "description": "The person or organization used, drove or owned the vehicle.",
    },
    "CONNECTED_TO": {
        "from": ["Person"], "to": ["PhoneNumber"],
        "description": "Person-to-phone: the number is registered to or used by the person.",
        "note": "Phone-to-phone CONTACT links also use CONNECTED_TO (see phone_to_phone).",
    },
    "LINKED_TO_EVIDENCE": {
        "from": ["Person", "Incident"], "to": ["Evidence"],
        "description": "The incident or person is documented in connection with the evidence item.",
    },
}


def relationship_allowed(rel_type: str, source_label: str, target_label: str) -> bool:
    """True if the relationship type may connect these two node labels."""
    spec = RELATIONSHIP_TYPES.get(rel_type)
    if spec is None:
        return False
    if rel_type == "CONNECTED_TO" and source_label == "PhoneNumber" and target_label == "PhoneNumber":
        return True  # call/contact link between two numbers
    return source_label in spec["from"] and target_label in spec["to"]


# --- Controlled vocabularies (validated by the Pydantic models) -----------
PERSON_STATUSES = ["under_investigation", "person_of_interest", "witness", "cleared", "cold_case"]
SENSITIVITY_LEVELS = ["standard", "sensitive"]
INCIDENT_STATUSES = ["open", "under_investigation", "closed", "cold_case"]
INCIDENT_CATEGORIES = [
    "Smuggling", "Drug Distribution", "Fraud", "Burglary", "Assault",
    "Forgery", "Money Laundering", "Handling Stolen Property", "Other",
]
ORG_TYPES = [
    "criminal_network", "street_crew", "front_company", "fraud_ring",
    "burglary_crew", "community_organization", "other",
]
ORG_STATUSES = ["active", "dormant", "dismantled"]
EVIDENCE_STATUSES = ["in_custody", "under_analysis", "released", "archived"]
LOCATION_TYPES = [
    "residence", "warehouse", "port", "public_market", "office_park", "shopping_arcade",
    "shop", "transit_station", "pier", "sports_facility", "community_center",
    "road_checkpoint", "office", "apartment_block", "other",
]
ROLES = ["admin", "investigator", "viewer"]

ROLE_DESCRIPTIONS = {
    "admin": "Full access: all records, user management and audit log.",
    "investigator": "Read and write case records, including sensitive ones; generate reports.",
    "viewer": "Read-only access to non-sensitive records (e.g. supervisory or analyst role).",
}


def label_from_id(entity_id: str) -> str | None:
    """Guess the label from an id prefix (P-001 -> Person)."""
    for label, meta in ENTITY_TYPES.items():
        if entity_id.startswith(meta["id_prefix"] + "-"):
            return label
    return None
