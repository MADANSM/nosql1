"""Network analytics.

Two engines produce the same result shape:

* NetworkX (default) - the graph is copied from Neo4j into Python and the
  algorithms run in memory.  Works everywhere, fine for graphs up to a few
  thousand nodes.
* Neo4j GDS (optional) - the Graph Data Science plugin runs the algorithms
  inside the database.  It is used automatically when ANALYTICS_ENGINE is
  "auto" (default) and the plugin is installed; "networkx" forces NetworkX
  and "gds" prefers GDS but still falls back if the plugin is missing.

IMPORTANT: centrality and community scores describe the structure of the
documented graph only.  They are investigative leads, never evidence of
guilt.  The API therefore attaches a `disclaimer` to every response.
"""
import logging
import uuid
from collections import defaultdict

import networkx as nx
from neo4j import Session

from app.core.config import get_settings
from app.core.exceptions import AppError
from app.services.entity_service import get_entity, to_entity
from app.services.graph_service import _check_labels, _check_rel_types, _visible

log = logging.getLogger("crime-network.analytics")

DISCLAIMER = (
    "Centrality and community scores describe how the documented graph is wired. "
    "A high score means an entity is well connected in the records, not that the "
    "person is guilty of anything. Use these metrics to prioritise further "
    "investigation, never as proof of criminal activity."
)

# Per-type contribution to the relationship-strength score (0..1 per link)
STRENGTH_WEIGHTS = {
    "KNOWS": 0.1,            # multiplied by the KNOWS weight (1-10)
    "MEMBER_OF": 0.25,
    "INVOLVED_IN": 0.2,
    "ASSOCIATED_WITH": 0.15,
    "USED_VEHICLE": 0.1,
    "CONNECTED_TO": 0.02,    # plus 0.01 per 10 calls, capped
    "LOCATED_AT": 0.05,
    "LINKED_TO_EVIDENCE": 0.1,
}


# ---------------------------------------------------------------------------
# Engine detection
# ---------------------------------------------------------------------------
def gds_available(session: Session) -> tuple[bool, str | None]:
    try:
        row = session.run(
            "SHOW PROCEDURES YIELD name WHERE name = 'gds.graph.project' RETURN count(*) AS n"
        ).single()
        if not row or not row["n"]:
            return False, None
        version = session.run("CALL gds.version() YIELD gdsVersion RETURN gdsVersion").single()
        return True, version["gdsVersion"] if version else None
    except Exception as exc:  # plugin missing or not allowed
        log.debug("GDS not available: %s", exc)
        return False, None


def resolve_engine(session: Session) -> dict:
    configured = get_settings().analytics_engine.lower()
    available, version = gds_available(session)
    if configured == "networkx":
        active = "networkx"
    elif configured == "gds":
        active = "gds" if available else "networkx"
    else:  # auto
        active = "gds" if available else "networkx"
    note = None
    if configured == "gds" and not available:
        note = "ANALYTICS_ENGINE=gds but the GDS plugin is not installed; NetworkX was used."
    return {"configured": configured, "active": active, "gds_available": available,
            "gds_version": version, "note": note}


# ---------------------------------------------------------------------------
# NetworkX helpers
# ---------------------------------------------------------------------------
def load_networkx(session: Session, labels: list[str] | None = None,
                  rel_types: list[str] | None = None, user: dict | None = None) -> nx.Graph:
    """Copy the (filtered) graph from Neo4j into an undirected NetworkX graph."""
    labels = _check_labels(labels)
    rel_types = _check_rel_types(rel_types)
    label_clause = " OR ".join(f"n:{l}" for l in labels)
    G = nx.Graph()
    for row in session.run(
        f"MATCH (n:Entity) WHERE {label_clause} RETURN properties(n) AS props, labels(n) AS labels"
    ):
        props = row["props"]
        if user is not None and not _visible(props, user):
            continue
        label = next(l for l in row["labels"] if l != "Entity")
        G.add_node(props["id"], label=label, props=props)
    for row in session.run(
        "MATCH (a:Entity)-[r]->(b:Entity) RETURN a.id AS s, type(r) AS type, b.id AS t, properties(r) AS props"
    ):
        if row["type"] not in rel_types:
            continue
        if not G.has_node(row["s"]) or not G.has_node(row["t"]):
            continue
        if G.has_edge(row["s"], row["t"]):
            # keep every link; parallel links are stored as a list of types
            G[row["s"]][row["t"]]["types"].append(row["type"])
            G[row["s"]][row["t"]]["links"].append({"type": row["type"], "properties": row["props"]})
        else:
            G.add_edge(row["s"], row["t"], types=[row["type"]],
                       links=[{"type": row["type"], "properties": row["props"]}])
    return G


def _node_out(G: nx.Graph, node_id: str, score: float, **extra) -> dict:
    data = G.nodes[node_id]
    entity = to_entity(data["props"], ["Entity", data["label"]], G.degree(node_id))
    return {**entity, "score": round(score, 4), **extra}


# ---------------------------------------------------------------------------
# GDS helpers
# ---------------------------------------------------------------------------
def _gds_project(session: Session, labels: list[str], rel_types: list[str]) -> tuple[str, int]:
    name = f"crime-{uuid.uuid4().hex[:8]}"
    rel_map = {t: {"orientation": "UNDIRECTED"} for t in rel_types}
    info = session.run(
        "CALL gds.graph.project($name, $labels, $rel_map) "
        "YIELD graphName, nodeCount, relationshipCount RETURN graphName, nodeCount, relationshipCount",
        name=name, labels=labels, rel_map=rel_map,
    ).single()
    return name, info["nodeCount"]


def _gds_drop(session: Session, name: str) -> None:
    try:
        session.run("CALL gds.graph.drop($name) YIELD graphName RETURN graphName", name=name).consume()
    except Exception:
        pass


def _gds_scores(session: Session, name: str, metric: str) -> list[dict]:
    if metric == "degree":
        query = f"CALL gds.degree.stream('{name}') YIELD nodeId, score RETURN nodeId, score"
    elif metric == "betweenness":
        query = f"CALL gds.betweenness.stream('{name}') YIELD nodeId, score RETURN nodeId, score"
    elif metric == "pagerank":
        query = f"CALL gds.pageRank.stream('{name}') YIELD nodeId, score RETURN nodeId, score"
    else:
        raise AppError(400, "invalid_metric", f"Unknown metric '{metric}'.")
    return session.run(query).data()


def _gds_communities(session: Session, name: str) -> list[dict]:
    return session.run(
        f"CALL gds.louvain.stream('{name}') YIELD nodeId, communityId RETURN nodeId, communityId"
    ).data()


# ---------------------------------------------------------------------------
# Public analytics
# ---------------------------------------------------------------------------
def network_summary(session: Session, user: dict, labels=None, rel_types=None) -> dict:
    G = load_networkx(session, labels, rel_types, user)
    n = G.number_of_nodes()
    m = G.number_of_edges()
    components = sorted((len(c) for c in nx.connected_components(G)), reverse=True) if n else []
    degree = sorted(((d, node) for node, d in G.degree()), reverse=True)[:5]
    betweenness = sorted(nx.betweenness_centrality(G).items(), key=lambda kv: -kv[1])[:5] if n else []
    communities = list(nx.community.greedy_modularity_communities(G)) if m else []
    engine = resolve_engine(session)
    return {
        "engine": engine,
        "nodes": n,
        "edges": m,
        "density": round(nx.density(G), 4) if n > 1 else 0.0,
        "avg_degree": round(2 * m / n, 2) if n else 0.0,
        "components": len(components),
        "largest_component": components[0] if components else 0,
        "isolated_nodes": sum(1 for _, d in G.degree() if d == 0),
        "avg_clustering": round(nx.average_clustering(G), 4) if n else 0.0,
        "modularity": round(nx.community.modularity(G, communities), 4) if communities else None,
        "community_count": len(communities),
        "top_degree": [_node_out(G, node, d) for d, node in degree],
        "top_betweenness": [_node_out(G, node, s) for node, s in betweenness],
        "disclaimer": DISCLAIMER,
    }


def centrality(session: Session, user: dict, metric: str = "degree", labels=None,
               rel_types=None, limit: int = 25, engine: str | None = None) -> dict:
    labels = _check_labels(labels)
    rel_types = _check_rel_types(rel_types)
    if metric not in ("degree", "betweenness", "pagerank"):
        raise AppError(400, "invalid_metric", f"Unknown metric '{metric}'.")
    info = resolve_engine(session)
    use_gds = (engine or info["active"]) == "gds" and info["gds_available"]
    note = info["note"]
    items: list[dict] = []

    if use_gds:
        name = None
        try:
            name, node_count = _gds_project(session, labels, rel_types)
            rows = _gds_scores(session, name, metric)
            out = []
            for row in rows:
                raw = row["score"]
                if metric == "degree":
                    score = raw / (node_count - 1) if node_count > 1 else 0.0
                elif metric == "betweenness":
                    # GDS returns unnormalised values; divide by (n-1)(n-2)/2 as NetworkX does
                    score = raw / ((node_count - 1) * (node_count - 2) / 2) if node_count > 2 else 0.0
                else:
                    score = raw
                out.append({"node_id": row["nodeId"], "score": score, "raw": raw})
            # map GDS node ids back to entity data with one Cypher query
            ids = [r["node_id"] for r in out]
            mapping = session.run(
                "MATCH (n:Entity) WHERE id(n) IN $ids RETURN id(n) AS gid, properties(n) AS props, labels(n) AS labels",
                ids=ids,
            ).data()
            by_gid = {r["gid"]: r for r in mapping}
            for r in out:
                data = by_gid.get(r["node_id"])
                if not data or not _visible(data["props"], user):
                    continue
                label = next(l for l in data["labels"] if l != "Entity")
                props = data["props"]
                items.append({
                    "id": props["id"], "label": label,
                    "name": props.get("name") or props.get("title") or props.get("plate")
                           or props.get("number") or props.get("description") or props["id"],
                    "properties": props,
                    "degree": int(r["raw"]) if metric == "degree" else 0,
                    "score": round(r["score"], 4),
                })
        except Exception as exc:
            log.warning("GDS %s failed, falling back to NetworkX: %s", metric, exc)
            note = f"GDS {metric} failed ({type(exc).__name__}); NetworkX was used instead."
            use_gds = False
            items = []
        finally:
            if name:
                _gds_drop(session, name)

    if not use_gds:
        G = load_networkx(session, labels, rel_types, user)
        if metric == "degree":
            scores = {node: d for node, d in G.degree()}
            n = G.number_of_nodes()
            items = [_node_out(G, node, d / (n - 1) if n > 1 else 0.0, raw_degree=d)
                     for node, d in sorted(scores.items(), key=lambda kv: -kv[1])]
        elif metric == "betweenness":
            scores = nx.betweenness_centrality(G)
            items = [_node_out(G, node, s) for node, s in sorted(scores.items(), key=lambda kv: -kv[1])]
        else:
            scores = nx.pagerank(G)
            items = [_node_out(G, node, s) for node, s in sorted(scores.items(), key=lambda kv: -kv[1])]

    items.sort(key=lambda i: -i["score"])
    return {
        "metric": metric,
        "engine": "gds" if use_gds else "networkx",
        "note": note,
        "labels": labels,
        "rel_types": rel_types,
        "normalized": True,
        "total": len(items),
        "items": items[:limit],
        "disclaimer": DISCLAIMER,
    }


def communities(session: Session, user: dict, labels=None, rel_types=None,
                 engine: str | None = None) -> dict:
    labels = _check_labels(labels)
    rel_types = _check_rel_types(rel_types)
    info = resolve_engine(session)
    use_gds = (engine or info["active"]) == "gds" and info["gds_available"]
    note = info["note"]
    groups: dict[int, list[str]] = defaultdict(list)
    modularity = None

    if use_gds:
        name = None
        try:
            name, _node_count = _gds_project(session, labels, rel_types)
            for row in _gds_communities(session, name):
                groups[row["communityId"]].append(row["nodeId"])
            stats = session.run(f"CALL gds.louvain.stats('{name}') YIELD communityCount, modularity "
                                "RETURN communityCount, modularity").single()
            modularity = round(stats["modularity"], 4) if stats else None
        except Exception as exc:
            log.warning("GDS louvain failed, falling back to NetworkX: %s", exc)
            note = f"GDS community detection failed ({type(exc).__name__}); NetworkX was used instead."
            use_gds = False
            groups = defaultdict(list)
        finally:
            if name:
                _gds_drop(session, name)

    G = load_networkx(session, labels, rel_types, user)
    result: list[dict] = []
    if use_gds:
        gid_to_id = {}
        if groups:
            ids = [i for members in groups.values() for i in members]
            for row in session.run(
                "MATCH (n:Entity) WHERE id(n) IN $ids RETURN id(n) AS gid, n.id AS id", ids=ids
            ):
                gid_to_id[row["gid"]] = row["id"]
        # Number communities 1..n by size so ids are stable and readable (GDS returns internal node ids)
        for number, (_cid, members) in enumerate(sorted(groups.items(), key=lambda kv: -len(kv[1])), start=1):
            node_ids = [gid_to_id[m] for m in members if m in gid_to_id and G.has_node(gid_to_id[m])]
            result.append(_community_out(G, number, node_ids))
    else:
        comms = list(nx.community.greedy_modularity_communities(G)) if G.number_of_edges() else []
        modularity = round(nx.community.modularity(G, comms), 4) if comms else None
        for number, members in enumerate(sorted(comms, key=len, reverse=True), start=1):
            result.append(_community_out(G, number, sorted(members)))

    return {
        "engine": "gds" if use_gds else "networkx",
        "note": note,
        "algorithm": "louvain" if use_gds else "greedy_modularity",
        "count": len(result),
        "modularity": modularity,
        "communities": result,
        "disclaimer": DISCLAIMER,
    }


def _community_out(G: nx.Graph, cid: int, node_ids: list[str]) -> dict:
    members = sorted(node_ids, key=lambda n: -G.degree(n))
    label_counts: dict[str, int] = defaultdict(int)
    for n in members:
        label_counts[G.nodes[n]["label"]] += 1
    # the "core" is the most connected member; helpful when naming a group
    core = max(members, key=lambda n: G.degree(n)) if members else None
    return {
        "id": cid,
        "size": len(members),
        "label_counts": dict(sorted(label_counts.items(), key=lambda kv: -kv[1])),
        "core": _node_out(G, core, 0.0, degree=G.degree(core)) if core else None,
        "members": [_node_out(G, n, 0.0, degree=G.degree(n)) for n in members],
    }


def relationship_strength(session: Session, user: dict, entity_id: str) -> dict:
    """Rank an entity's neighbours by a transparent strength score."""
    center = get_entity(session, entity_id, user)
    rows = session.run(
        """
        MATCH (c:Entity {id: $id})-[r]-(o:Entity)
        RETURN o.id AS id, properties(o) AS props, labels(o) AS labels,
               collect([type(r), properties(r), startNode(r) = c]) AS links,
               count { (o)--() } AS degree
        """,
        id=entity_id,
    ).data()
    neighbours = []
    for row in rows:
        entity = to_entity(row["props"], row["labels"], row["degree"])
        if not _visible(entity["properties"], user):
            continue
        score = 0.0
        types: list[str] = []
        for rel_type, props, outgoing in row["links"]:
            types.append(rel_type)
            base = STRENGTH_WEIGHTS.get(rel_type, 0.05)
            if rel_type == "KNOWS":
                weight = props.get("weight", 5)
                score += base * weight  # 0.1 * weight(1..10) = 0.1 .. 1.0
            elif rel_type == "CONNECTED_TO":
                calls = props.get("call_count", 0) or 0
                score += base + min(calls, 300) / 300 * 0.3
            else:
                score += base
        score = round(min(score, 1.0), 3)
        level = "strong" if score >= 0.7 else "moderate" if score >= 0.3 else "weak"
        neighbours.append({
            **entity,
            "score": score,
            "level": level,
            "types": sorted(set(types)),
            "link_count": len(row["links"]),
            "direction": "outgoing" if all(l[2] for l in row["links"]) else
                         "incoming" if all(not l[2] for l in row["links"]) else "both",
        })
    neighbours.sort(key=lambda n: (-n["score"], -n["degree"], n["name"]))
    levels = {"strong": 0, "moderate": 0, "weak": 0}
    for n in neighbours:
        levels[n["level"]] += 1
    return {
        "entity": center,
        "neighbours": neighbours,
        "levels": levels,
        "formula": (
            "score = sum over links: KNOWS weight/10, MEMBER_OF 0.25, INVOLVED_IN 0.2, "
            "ASSOCIATED_WITH 0.15, LINKED_TO_EVIDENCE 0.1, USED_VEHICLE 0.1, LOCATED_AT 0.05, "
            "CONNECTED_TO 0.02 + up to 0.3 for call volume; capped at 1.0. "
            "strong >= 0.7, moderate >= 0.3, otherwise weak."
        ),
        "disclaimer": DISCLAIMER,
    }


def simple_paths(session: Session, user: dict, from_id: str, to_id: str,
                 max_hops: int = 4, limit: int = 10, rel_types=None) -> dict:
    """All simple routes between two entities up to `max_hops` (NetworkX)."""
    get_entity(session, from_id, user)
    get_entity(session, to_id, user)
    G = load_networkx(session, None, rel_types, user)
    if not G.has_node(from_id) or not G.has_node(to_id):
        raise AppError(404, "not_found", "One of the entities is outside the selected relationship types.")
    max_hops = max(1, min(int(max_hops), 5))
    paths = list(nx.all_simple_paths(G, from_id, to_id, cutoff=max_hops))[:limit]
    result = []
    for path in paths:
        hops = []
        for a, b in zip(path, path[1:]):
            hops.append({"source": a, "target": b, "types": G[a][b]["types"],
                         "links": G[a][b]["links"]})
        result.append({"nodes": [G.nodes[n]["props"]["id"] for n in path], "hops": hops,
                       "length": len(path) - 1})
    return {"from": from_id, "to": to_id, "max_hops": max_hops, "count": len(result),
            "truncated": len(list(nx.all_simple_paths(G, from_id, to_id, cutoff=max_hops))) > limit,
            "paths": result, "disclaimer": DISCLAIMER}


def node_detail(session: Session, user: dict, entity_id: str) -> dict:
    """Centrality values and community membership of one entity."""
    entity = get_entity(session, entity_id, user)
    G = load_networkx(session, None, None, user)
    node_id = entity["id"]
    if not G.has_node(node_id):
        return {"entity": entity, "in_graph": False}
    n = G.number_of_nodes()
    degree = G.degree(node_id)
    all_betweenness = nx.betweenness_centrality(G)
    betweenness = all_betweenness.get(node_id, 0.0)
    # Same engine and numbering as the Communities tab, so "#3" means the same group on every page
    own = next((c for c in communities(session, user)["communities"]
                if any(m["id"] == node_id for m in c["members"])), None)
    return {
        "entity": entity,
        "in_graph": True,
        "degree": degree,
        "degree_centrality": round(degree / (n - 1), 4) if n > 1 else 0.0,
        "betweenness": round(betweenness, 4),
        "degree_rank": 1 + sum(1 for _, d in G.degree() if d > degree),
        "betweenness_rank": 1 + sum(1 for s in all_betweenness.values() if s > betweenness),
        "community": {"id": own["id"], "size": own["size"]} if own else None,
        "clustering": round(nx.clustering(G, node_id), 4),
        "density": round(nx.density(G), 4),
        "disclaimer": DISCLAIMER,
    }
