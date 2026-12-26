// ---------------------------------------------------------------------------
// Example Cypher queries for the Crime Network Relationship Analysis system.
// Run them in Neo4j Browser or with:  cat database/queries.cypher | cypher-shell -u neo4j -p <password>
// All names and records are fictional.
// ---------------------------------------------------------------------------

// ===== 1. Schema: constraints and indexes (see schema.cypher) ==============
CREATE CONSTRAINT entity_id IF NOT EXISTS FOR (e:Entity) REQUIRE e.id IS UNIQUE;
CREATE INDEX person_name IF NOT EXISTS FOR (p:Person) ON (p.name);

// ===== 2. Create nodes with parameters =====================================
// Pass parameters instead of building strings:
//   :param personId => 'P-900'; :param name => 'Example Person'
CREATE (p:Person:Entity {id: $personId, name: $name, aliases: [], status: 'person_of_interest',
                        sensitivity: 'standard', data_source: 'synthetic', fictional: true,
                        created_at: datetime()});

// ===== 3. Create relationships =============================================
MATCH (p:Person {id: 'P-001'}), (o:Organization {id: 'ORG-01'})
CREATE (p)-[:MEMBER_OF {role: 'member', since: 2020}]->(o);

MATCH (a:Person {id: 'P-001'}), (b:Person {id: 'P-002'})
CREATE (a)-[:KNOWS {weight: 3, notes: 'Documented acquaintance'}]->(b);

// ===== 4. Direct connections of an entity ==================================
MATCH (e:Entity {id: 'P-009'})-[r]-(other:Entity)
RETURN type(r) AS relationship, other.id AS id, other.name AS name,
       labels(other)[0] AS entityType, properties(r) AS details
ORDER BY entityType, other.name;

// ===== 5. Indirect connections (two steps) =================================
MATCH path = (e:Entity {id: 'P-009'})-[*1..2]-(other:Entity)
WHERE other.id <> 'P-009'
RETURN DISTINCT other.id AS id, other.name AS name, length(path) AS steps
ORDER BY steps, other.name;

// ===== 6. Shortest path between two entities ===============================
MATCH path = shortestPath((a:Entity {id: 'P-009'})-[*..15]-(b:Entity {id: 'P-002'}))
RETURN [n IN nodes(path) | n.name] AS route, length(path) AS hops;

// Alternative routes (up to five)
MATCH path = (a:Entity {id: 'P-009'})-[*..6]-(b:Entity {id: 'P-002'})
WITH path ORDER BY length(path) LIMIT 5
RETURN [n IN nodes(path) | n.name] AS route, length(path) AS hops;

// ===== 7. Shared connections ===============================================
MATCH (a:Entity {id: 'P-009'})-[]-(shared:Entity)-[]-(b:Entity {id: 'P-002'})
RETURN shared.id AS id, shared.name AS name, labels(shared)[0] AS entityType;

// ===== 8. Degree centrality (plain Cypher) =================================
MATCH (e:Entity)
WHERE NOT e:User
RETURN e.id AS id, e.name AS name, count { (e)-[]-() } AS degree
ORDER BY degree DESC LIMIT 10;

// ===== 9. Centrality and communities with Graph Data Science ==============
// Requires the GDS plugin (GDS 2.13.x for Neo4j 5.26). Without it the
// application computes the same metrics with NetworkX.
CALL gds.graph.project('crime_network', 'Entity', { ALL: { orientation: 'UNDIRECTED' } });

CALL gds.degree.stream('crime_network') YIELD nodeId, score
RETURN gds.util.asNode(nodeId).id AS id, gds.util.asNode(nodeId).name AS name, score AS degree
ORDER BY degree DESC LIMIT 10;

CALL gds.betweenness.stream('crime_network') YIELD nodeId, score
RETURN gds.util.asNode(nodeId).name AS name, round(score, 4) AS betweenness
ORDER BY betweenness DESC LIMIT 10;

CALL gds.louvain.stream('crime_network') YIELD nodeId, communityId
WITH communityId, collect(gds.util.asNode(nodeId).name) AS members
RETURN communityId, size(members) AS size ORDER BY size DESC;

CALL gds.graph.drop('crime_network');

// ===== 10. Dashboard statistics ============================================
MATCH (e:Entity) RETURN labels(e)[0] AS entityType, count(e) AS count ORDER BY count DESC;

MATCH ()-[r]->() WHERE NOT type(r) IN ['PERFORMED', 'GENERATED']
RETURN type(r) AS relationship, count(r) AS count ORDER BY count DESC;
