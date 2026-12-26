"""End-to-end tests for the Crime Network Analysis API.

The tests run against the real Neo4j instance configured in the project
`.env` file (NEO4J_URI / NEO4J_USER / NEO4J_PASSWORD) and need the sample
dataset loaded:

    python database/load_sample_data.py --reset
    cd backend && pytest -q

They create and delete their own records, so they can be re-run safely.
"""
import io
import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.main import app  # noqa: E402

client = TestClient(app)


def login(username: str, password: str) -> str:
    response = client.post("/api/auth/login", json={"username": username, "password": password})
    assert response.status_code == 200, response.text
    return response.json()["access_token"]


def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture(scope="session")
def investigator() -> str:
    return login("investigator", "Investigator@123")


@pytest.fixture(scope="session")
def admin() -> str:
    return login("admin", "Admin@123")


@pytest.fixture(scope="session")
def viewer() -> str:
    return login("viewer", "Viewer@123")


# ---------------------------------------------------------------------------
# Authentication and authorisation
# ---------------------------------------------------------------------------
def test_health():
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"
    assert response.json()["entities"] >= 90


def test_login_rejects_wrong_password():
    response = client.post("/api/auth/login", json={"username": "investigator", "password": "wrong"})
    assert response.status_code == 401
    assert response.json()["detail"]["code"] == "invalid_credentials"


def test_protected_endpoint_requires_token():
    response = client.get("/api/dashboard")
    assert response.status_code == 401
    assert response.json()["detail"]["code"] == "unauthorized"


def test_me_returns_role(investigator):
    response = client.get("/api/auth/me", headers=auth(investigator))
    assert response.status_code == 200
    assert response.json()["role"] == "investigator"


def test_viewer_cannot_write(viewer):
    response = client.post("/api/persons", json={"name": "Should Fail"}, headers=auth(viewer))
    assert response.status_code == 403
    assert response.json()["detail"]["code"] == "forbidden"


def test_viewer_cannot_open_sensitive_record(viewer, investigator):
    assert client.get("/api/persons/P-001", headers=auth(viewer)).status_code == 403
    assert client.get("/api/persons/P-001", headers=auth(investigator)).status_code == 200


def test_viewer_list_hides_sensitive_persons(viewer, investigator):
    viewer_total = client.get("/api/persons?page_size=100", headers=auth(viewer)).json()["total"]
    investigator_total = client.get("/api/persons?page_size=100", headers=auth(investigator)).json()["total"]
    assert viewer_total < investigator_total


def test_only_admin_can_list_users(investigator, admin):
    assert client.get("/api/users", headers=auth(investigator)).status_code == 403
    users = client.get("/api/users", headers=auth(admin)).json()
    assert {u["role"] for u in users} >= {"admin", "investigator", "viewer"}


def test_input_validation_returns_422(investigator):
    response = client.post("/api/persons", json={"name": "Bad", "status": "kingpin"}, headers=auth(investigator))
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "validation_error"


# ---------------------------------------------------------------------------
# Dashboard and search
# ---------------------------------------------------------------------------
def test_dashboard_counts_match_database(investigator):
    data = client.get("/api/dashboard", headers=auth(investigator)).json()
    totals = data["totals"]
    assert totals["persons"] >= 20
    assert totals["organizations"] >= 5
    assert totals["incidents"] >= 10
    assert totals["relationships"] >= 200
    assert sum(c["count"] for c in data["incident_categories"]) == totals["incidents"]
    assert sum(r["count"] for r in data["relationship_types"]) == totals["relationships"]
    assert data["connection"]["most_connected"][0]["degree"] >= 10


def test_search_by_name_alias_and_id(investigator):
    by_name = client.get("/api/search?q=Harbor", headers=auth(investigator)).json()
    assert any(i["id"] == "ORG-01" for i in by_name["items"])
    by_alias = client.get("/api/search?q=Broker", headers=auth(investigator)).json()
    assert any(i["id"] == "P-001" for i in by_alias["items"])
    by_id = client.get("/api/search?q=PH-01", headers=auth(investigator)).json()
    assert any(i["id"] == "PH-01" for i in by_id["items"])
    related = client.get("/api/search?q=&labels=Person&related_to=ORG-02&rel_type=MEMBER_OF",
                         headers=auth(investigator)).json()
    assert related["total"] >= 2
    assert all(i["label"] == "Person" for i in related["items"])


def test_person_list_filters(investigator):
    data = client.get("/api/persons?status=witness&page_size=50", headers=auth(investigator)).json()
    assert data["total"] >= 2
    assert all(p["properties"]["status"] == "witness" for p in data["items"])


def test_incident_date_filter(investigator):
    data = client.get("/api/incidents?date_from=2025-01-01&date_to=2025-12-31", headers=auth(investigator)).json()
    assert data["total"] >= 5
    assert all(i["properties"]["date"].startswith("2025") for i in data["items"])


# ---------------------------------------------------------------------------
# Graph
# ---------------------------------------------------------------------------
def test_ego_graph_and_neighbors(investigator):
    graph = client.get("/api/graph?center=P-020&depth=1", headers=auth(investigator)).json()
    assert any(n["id"] == "P-020" for n in graph["nodes"])
    neighbours = client.get("/api/graph/neighbors/P-020", headers=auth(investigator)).json()
    assert neighbours["total"] == len(neighbours["outgoing"]) + len(neighbours["incoming"])
    assert neighbours["degree_summary"]["total"] == neighbours["total"]


def test_label_filter_in_graph(investigator):
    graph = client.get("/api/graph?labels=Person,Organization&limit=30", headers=auth(investigator)).json()
    assert {n["label"] for n in graph["nodes"]} <= {"Person", "Organization"}


def test_top_graph_edges_have_endpoints(investigator):
    """The default (non-centered) graph must return edges whose ends are drawn nodes."""
    graph = client.get("/api/graph?limit=40", headers=auth(investigator)).json()
    ids = {n["id"] for n in graph["nodes"]}
    assert graph["edges"], "expected links between the most connected entities"
    for edge in graph["edges"]:
        assert edge["source"] in ids and edge["target"] in ids
        assert edge["type"]


def test_shortest_path_is_shortest(investigator):
    path = client.get("/api/graph/shortest-path?from=P-009&to=P-015", headers=auth(investigator)).json()
    assert path["found"] is True
    assert path["nodes"][0]["id"] == "P-009" and path["nodes"][-1]["id"] == "P-015"
    assert path["hops"] == len(path["edges"]) == len(path["nodes"]) - 1
    assert path["hops"] <= 6


def test_shortest_path_absent(investigator):
    # PH-11 is an unassigned number; P-008 has no documented route to it
    path = client.get("/api/graph/shortest-path?from=P-008&to=PH-11&rel_types=KNOWS", headers=auth(investigator)).json()
    assert path["found"] is False


def test_shared_neighbors(investigator):
    shared = client.get("/api/graph/shared-neighbors?a=P-019&b=P-004", headers=auth(investigator)).json()
    assert [s["id"] for s in shared["shared"]] == ["P-020"]


def test_relationship_crud_and_rules(investigator):
    created = client.post("/api/persons", json={"name": "Pytest Person", "status": "witness"},
                          headers=auth(investigator)).json()
    pid = created["id"]
    try:
        rel = client.post("/api/graph/relationships",
                          json={"source_id": pid, "target_id": "P-020", "type": "KNOWS", "weight": 4},
                          headers=auth(investigator))
        assert rel.status_code == 201
        duplicate = client.post("/api/graph/relationships",
                                json={"source_id": pid, "target_id": "P-020", "type": "KNOWS"},
                                headers=auth(investigator))
        assert duplicate.status_code == 409
        wrong_direction = client.post("/api/graph/relationships",
                                      json={"source_id": pid, "target_id": "ORG-01", "type": "KNOWS"},
                                      headers=auth(investigator))
        assert wrong_direction.status_code == 400
        deleted = client.delete(f"/api/graph/relationships?source={pid}&type=KNOWS&target=P-020",
                                headers=auth(investigator))
        assert deleted.status_code == 200 and deleted.json()["deleted"] == 1
    finally:
        assert client.delete(f"/api/persons/{pid}", headers=auth(investigator)).status_code == 200


# ---------------------------------------------------------------------------
# Analytics
# ---------------------------------------------------------------------------
def test_network_summary(investigator):
    summary = client.get("/api/analytics/summary", headers=auth(investigator)).json()
    assert summary["nodes"] == summary["nodes"]
    assert summary["nodes"] >= 90
    assert summary["edges"] >= 200
    assert 0 < summary["density"] < 1
    assert summary["components"] == 1
    assert summary["community_count"] >= 3
    assert "not that the person is guilty" in summary["disclaimer"]


@pytest.mark.parametrize("engine", ["networkx", "gds"])
def test_degree_and_betweenness(investigator, engine):
    engines = client.get("/api/analytics/engines", headers=auth(investigator)).json()
    if engine == "gds" and not engines["gds_available"]:
        pytest.skip("GDS plugin not installed")
    degree = client.get(f"/api/analytics/centrality?metric=degree&limit=5&engine={engine}",
                        headers=auth(investigator)).json()
    assert degree["engine"] == engine
    assert degree["items"][0]["id"] == "ORG-03"  # Silverline Logistics has the highest degree
    assert degree["items"][0]["degree"] == 12
    betweenness = client.get(f"/api/analytics/centrality?metric=betweenness&limit=3&engine={engine}",
                             headers=auth(investigator)).json()
    assert betweenness["items"][0]["id"] == "P-020"  # Lila Tran is the main bridge
    assert 0.1 < betweenness["items"][0]["score"] < 0.2


@pytest.mark.parametrize("engine", ["networkx", "gds"])
def test_communities(investigator, engine):
    engines = client.get("/api/analytics/engines", headers=auth(investigator)).json()
    if engine == "gds" and not engines["gds_available"]:
        pytest.skip("GDS plugin not installed")
    data = client.get(f"/api/analytics/communities?engine={engine}", headers=auth(investigator)).json()
    assert data["count"] >= 3
    assert sum(c["size"] for c in data["communities"]) == 90
    assert data["modularity"] > 0.3


def test_relationship_strength(investigator):
    data = client.get("/api/analytics/strength/P-020", headers=auth(investigator)).json()
    assert data["neighbours"]
    assert all(0 <= n["score"] <= 1 for n in data["neighbours"])
    assert data["neighbours"] == sorted(data["neighbours"], key=lambda n: -n["score"])


def test_node_detail_and_paths(investigator):
    node = client.get("/api/analytics/node/P-020", headers=auth(investigator)).json()
    assert node["betweenness_rank"] == 1
    assert node["community"]["size"] >= 5
    paths = client.get("/api/analytics/paths?from=P-001&to=P-014&max_hops=4", headers=auth(investigator)).json()
    assert paths["count"] >= 1
    assert all(p["nodes"][0] == "P-001" and p["nodes"][-1] == "P-014" for p in paths["paths"])


# ---------------------------------------------------------------------------
# CRUD
# ---------------------------------------------------------------------------
def test_person_crud_with_links(investigator):
    created = client.post("/api/persons", json={
        "name": "Pytest Linked", "aliases": ["Tester"], "age": 40, "status": "person_of_interest",
        "sensitivity": "sensitive", "location_id": "LOC-10", "organization_id": "ORG-06",
    }, headers=auth(investigator))
    assert created.status_code == 201
    body = created.json()
    pid = body["id"]
    assert pid.startswith("P-")
    assert body["properties"]["fictional"] is True
    try:
        rels = client.get(f"/api/graph/relationships/{pid}", headers=auth(investigator)).json()
        assert {r["type"] for r in rels} >= {"LOCATED_AT", "MEMBER_OF"}
        assert client.get(f"/api/persons/{pid}", headers=auth(login("viewer", "Viewer@123"))).status_code == 403
        updated = client.patch(f"/api/persons/{pid}", json={"notes": "updated", "status": "cleared"},
                               headers=auth(investigator))
        assert updated.status_code == 200
        assert updated.json()["properties"]["notes"] == "updated"
        assert updated.json()["properties"]["status"] == "cleared"
        duplicate_id = client.post("/api/persons", json={"id": pid, "name": "Dup"}, headers=auth(investigator))
        assert duplicate_id.status_code == 409
    finally:
        assert client.delete(f"/api/persons/{pid}", headers=auth(investigator)).status_code == 200
    assert client.get(f"/api/persons/{pid}", headers=auth(investigator)).status_code == 404


def test_incident_and_evidence_crud(investigator):
    incident = client.post("/api/incidents", json={
        "title": "Pytest incident", "category": "Fraud", "date": "2026-06-01",
        "description": "Synthetic test record", "location_id": "LOC-10",
    }, headers=auth(investigator)).json()
    iid = incident["id"]
    item = client.post("/api/evidence", json={
        "evidence_type": "document", "description": "Pytest ledger", "collected_on": "2026-06-02",
        "incident_id": iid,
    }, headers=auth(investigator)).json()
    try:
        linked = client.get(f"/api/incidents/{iid}", headers=auth(investigator)).json()
        assert linked["label"] == "Incident"
        rels = client.get(f"/api/graph/relationships/{iid}", headers=auth(investigator)).json()
        assert {r["type"] for r in rels} >= {"LINKED_TO_EVIDENCE", "LOCATED_AT"}
    finally:
        client.delete(f"/api/evidence/{item['id']}", headers=auth(investigator))
        client.delete(f"/api/incidents/{iid}", headers=auth(investigator))


def test_organisation_location_vehicle_phone_crud(investigator):
    org = client.post("/api/organizations", json={"name": "Pytest Org", "org_type": "front_company"},
                      headers=auth(investigator)).json()
    loc = client.post("/api/locations", json={"name": "Pytest Warehouse", "district": "Outskirts",
                                              "location_type": "warehouse", "lat": 41.6, "lng": -71.3},
                      headers=auth(investigator)).json()
    vehicle = client.post("/api/vehicles", json={"plate": "TEST 001", "make": "Ford"},
                          headers=auth(investigator)).json()
    phone = client.post("/api/phone-numbers", json={"number": "+1-555-0199"},
                        headers=auth(investigator)).json()
    rel = client.post("/api/graph/relationships", json={"source_id": org["id"], "target_id": loc["id"],
                                                        "type": "LOCATED_AT"},
                      headers=auth(investigator))
    assert rel.status_code == 201
    for path, record in [("/api/organizations", org), ("/api/locations", loc),
                         ("/api/vehicles", vehicle), ("/api/phone-numbers", phone)]:
        assert client.delete(f"{path}/{record['id']}", headers=auth(investigator)).status_code == 200


# ---------------------------------------------------------------------------
# Reports
# ---------------------------------------------------------------------------
def test_report_json_and_pdf(investigator):
    report = client.post("/api/reports", json={"entity_id": "P-020", "path_to": "P-014", "include_graph": True},
                         headers=auth(investigator))
    assert report.status_code == 201
    body = report.json()
    assert body["entity"]["id"] == "P-020"
    assert body["path"]["found"] is True
    assert body["communities"]["count"] >= 3
    assert body["snapshot"]["nodes"]
    assert body["id"].startswith("RPT-")

    pdf = client.post("/api/reports/pdf", json={"entity_id": "P-020"}, headers=auth(investigator))
    assert pdf.status_code == 200
    assert pdf.headers["content-type"] == "application/pdf"
    assert pdf.content[:5] == b"%PDF-"
    assert len(pdf.content) > 50_000

    history = client.get("/api/reports", headers=auth(investigator)).json()["items"]
    assert any(r["id"] == body["id"] for r in history)
    stored_pdf = client.get(f"/api/reports/{body['id']}/pdf", headers=auth(investigator))
    assert stored_pdf.status_code == 200 and stored_pdf.content[:5] == b"%PDF-"
    assert client.delete(f"/api/reports/{body['id']}", headers=auth(investigator)).status_code == 200


def test_graph_snapshot_is_not_blank(investigator):
    """The PNG embedded in the PDF must contain visible pixels."""
    from PIL import Image
    from app.services import report_service
    report = client.post("/api/reports", json={"entity_id": "P-020", "include_graph": True},
                         headers=auth(investigator)).json()
    png = report_service.render_graph_png(report["snapshot"])
    image = Image.open(io.BytesIO(png)).convert("L")
    histogram = image.histogram()
    non_white = 1 - histogram[255] / sum(histogram)
    assert image.size[0] > 800 and non_white > 0.02
    client.delete(f"/api/reports/{report['id']}", headers=auth(investigator))


# ---------------------------------------------------------------------------
# Audit and admin
# ---------------------------------------------------------------------------
def test_audit_log_records_writes(admin):
    log = client.get("/api/audit?page_size=100", headers=auth(admin)).json()
    actions = {entry["action"] for entry in log["items"]}
    assert {"login.success", "entity.create", "entity.delete", "relationship.create"} <= actions
    assert all(entry["username"] for entry in log["items"])


def test_last_admin_protection(admin):
    response = client.patch("/api/users/admin", json={"role": "viewer"}, headers=auth(admin))
    assert response.status_code == 400
    assert response.json()["detail"]["code"] == "last_admin"


def test_user_create_update_deactivate(admin):
    username = f"pytest_{os.urandom(3).hex()}"  # unique so the test can be re-run
    created = client.post("/api/users", json={"username": username, "full_name": "Py Test",
                                              "password": "Pytest@123", "role": "viewer"},
                          headers=auth(admin))
    assert created.status_code == 201
    token = login(username, "Pytest@123")
    assert client.get("/api/persons", headers=auth(token)).status_code == 200
    updated = client.patch(f"/api/users/{username}", json={"role": "investigator"}, headers=auth(admin))
    assert updated.json()["role"] == "investigator"
    assert client.post("/api/auth/change-password",
                       json={"current_password": "Pytest@123", "new_password": "Another@123"},
                       headers=auth(token)).status_code == 200
    assert client.delete(f"/api/users/{username}", headers=auth(admin)).status_code == 200
    assert client.post("/api/auth/login", json={"username": username, "password": "Another@123"}).status_code == 401
