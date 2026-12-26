// ---------------------------------------------------------------------------
// Crime Network Relationship Analysis System - Neo4j schema
// ---------------------------------------------------------------------------
// Every domain node (Person, Organization, Incident, Location, Vehicle,
// PhoneNumber, Evidence) carries the base label `Entity` plus one type
// label. This gives every node one globally unique `id` (P-001, ORG-01, ...)
// and lets the application query "all entities" with a single label match.
//
// The script is idempotent: run it as often as you like.
//   cat database/schema.cypher | cypher-shell -u neo4j -p <password>
// ---------------------------------------------------------------------------

// ===== 1. Uniqueness constraints (also create backing indexes) ============

// One ID namespace for all seven entity types.
CREATE CONSTRAINT entity_id IF NOT EXISTS
FOR (e:Entity) REQUIRE e.id IS UNIQUE;

// Investigator accounts are stored in the same database under the label User.
CREATE CONSTRAINT user_username IF NOT EXISTS
FOR (u:User) REQUIRE u.username IS UNIQUE;

CREATE CONSTRAINT audit_id IF NOT EXISTS
FOR (a:AuditLog) REQUIRE a.id IS UNIQUE;

// ===== 2. Indexes for the filters used by the API ==========================

// Search by name and alias.
CREATE INDEX person_name IF NOT EXISTS FOR (p:Person) ON (p.name);
CREATE INDEX person_status IF NOT EXISTS FOR (p:Person) ON (p.status);

// Incident table filters.
CREATE INDEX incident_category IF NOT EXISTS FOR (i:Incident) ON (i.category);
CREATE INDEX incident_status IF NOT EXISTS FOR (i:Incident) ON (i.status);
CREATE INDEX incident_date IF NOT EXISTS FOR (i:Incident) ON (i.date);

// Geographic distribution (district) and "recently added" ordering.
CREATE INDEX location_district IF NOT EXISTS FOR (l:Location) ON (l.district);
CREATE INDEX entity_created_at IF NOT EXISTS FOR (e:Entity) ON (e.created_at);

// Audit log is queried by time.
CREATE INDEX audit_timestamp IF NOT EXISTS FOR (a:AuditLog) ON (a.timestamp);

// Relationship strength uses KNOWS.weight.
CREATE INDEX knows_weight IF NOT EXISTS
FOR ()-[r:KNOWS]-() ON (r.weight);
