"""Investigation reports: assemble the data, store a copy in Neo4j and export
to PDF with ReportLab."""
import io
import json
import uuid
from datetime import datetime, timezone

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import networkx as nx
from neo4j import Session
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (Image, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle)

from app.core.exceptions import AppError, not_found
from app.core.schema import ENTITY_TYPES, RELATIONSHIP_TYPES
from app.services import analytics_service, graph_service
from app.services.entity_service import get_entity

NAVY = colors.HexColor("#0f1b2d")
BLUE = colors.HexColor("#3b82f6")
GREY = colors.HexColor("#4b5563")
LIGHT = colors.HexColor("#eef2f7")
RED = colors.HexColor("#b91c1c")

DISCLAIMER = analytics_service.DISCLAIMER


# ---------------------------------------------------------------------------
# Report data
# ---------------------------------------------------------------------------
def build_report(session: Session, user: dict, entity_id: str, path_to: str | None = None,
                 include_communities: bool = True, include_graph: bool = True,
                 title: str | None = None) -> dict:
    entity = get_entity(session, entity_id, user)
    label = entity["label"]
    name = entity["name"]
    report_title = title or f"Network Relationship Report: {name}"

    relationships = graph_service.list_relationships(session, entity_id, user)
    by_type: dict[str, int] = {}
    connected_labels: dict[str, int] = {}
    for rel in relationships:
        by_type[rel["type"]] = by_type.get(rel["type"], 0) + 1
        connected_labels[rel["other"]["label"]] = connected_labels.get(rel["other"]["label"], 0) + 1
    for rel in relationships:
        rel["description"] = RELATIONSHIP_TYPES[rel["type"]]["description"]

    metrics = analytics_service.node_detail(session, user, entity_id)
    strength = analytics_service.relationship_strength(session, user, entity_id)
    path = graph_service.shortest_path(session, user, entity_id, path_to) if path_to else None

    communities = None
    if include_communities:
        comms = analytics_service.communities(session, user)
        own = metrics.get("community")
        communities = {
            "engine": comms["engine"],
            "algorithm": comms["algorithm"],
            "modularity": comms["modularity"],
            "count": comms["count"],
            "items": [
                {
                    "id": c["id"], "size": c["size"], "label_counts": c["label_counts"],
                    "core": c["core"]["name"] if c["core"] else None,
                    "members": [m["name"] for m in c["members"]][:12],
                    "is_own": own is not None and c["id"] == own["id"],
                }
                for c in comms["communities"]
            ],
        }

    snapshot = None
    if include_graph:
        g = graph_service.get_graph(session, user, center=entity_id, depth=2, limit=120)
        snapshot = {"nodes": [{"id": n["id"], "label": n["label"], "name": n["name"]} for n in g["nodes"]],
                    "edges": [{"source": e["source"], "target": e["target"], "type": e["type"]} for e in g["edges"]],
                    "center": entity_id}

    return {
        "title": report_title,
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "generated_by": user["username"],
        "entity": entity,
        "sensitivity": entity["properties"].get("sensitivity", "standard"),
        "fictional": bool(entity["properties"].get("fictional", False)),
        "relationships": relationships[:60],
        "relationship_summary": [
            {"type": t, "count": c, "description": RELATIONSHIP_TYPES[t]["description"]}
            for t, c in sorted(by_type.items(), key=lambda kv: -kv[1])
        ],
        "connected_labels": sorted(
            [{"label": l, "count": c} for l, c in connected_labels.items()], key=lambda x: -x["count"]
        ),
        "metrics": metrics,
        "strength": {
            "levels": strength["levels"],
            "formula": strength["formula"],
            "top": strength["neighbours"][:10],
        },
        "path": path,
        "communities": communities,
        "snapshot": snapshot,
        "disclaimer": DISCLAIMER,
    }


def save_report(session: Session, user: dict, report: dict, fmt: str) -> str:
    report_id = f"RPT-{datetime.now().strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
    session.run(
        """
        MATCH (u:User {username: $username})
        CREATE (u)-[:GENERATED]->(r:Report {
            id: $id, created_at: $created, entity_id: $entity_id, title: $title,
            format: $format, data: $data
        })
        """,
        username=user["username"], id=report_id, created=report["generated_at"],
        entity_id=report["entity"]["id"], title=report["title"], format=fmt,
        data=json.dumps(report, default=str),
    ).consume()
    return report_id


def get_report(session: Session, report_id: str) -> dict:
    row = session.run("MATCH (r:Report {id: $id}) RETURN r.id AS id, r.data AS data", id=report_id).single()
    if row is None:
        raise not_found("Report", report_id)
    report = json.loads(row["data"])
    report["id"] = row["id"]
    return report


def list_reports(session: Session, limit: int = 50) -> list[dict]:
    rows = session.run(
        """
        MATCH (u:User)-[:GENERATED]->(r:Report)
        RETURN r.id AS id, r.created_at AS created_at, r.entity_id AS entity_id, r.title AS title,
               r.format AS format, u.username AS username
        ORDER BY r.created_at DESC LIMIT $limit
        """,
        limit=limit,
    ).data()
    return rows


def delete_report(session: Session, report_id: str) -> None:
    result = session.run("MATCH (r:Report {id: $id}) DETACH DELETE r RETURN count(r) AS n", id=report_id).single()
    if not result["n"]:
        raise not_found("Report", report_id)


# ---------------------------------------------------------------------------
# PDF rendering
# ---------------------------------------------------------------------------
def _find_font(basenames: list[str]) -> str | None:
    import os
    candidates = [
        "/usr/share/fonts/truetype/dejavu", "/usr/share/fonts/truetype/liberation",
        "/usr/share/fonts/TTF", "/Library/Fonts", "C:/Windows/Fonts",
    ]
    for folder in candidates:
        for base in basenames:
            path = os.path.join(folder, base)
            if os.path.exists(path):
                return path
    return None


def _register_fonts():
    """Use DejaVu Sans when available; fall back to ReportLab's Helvetica."""
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont

    regular = _find_font(["DejaVuSans.ttf", "LiberationSans-Regular.ttf", "Arial.ttf"])
    bold = _find_font(["DejaVuSans-Bold.ttf", "LiberationSans-Bold.ttf", "Arial Bold.ttf"])
    if regular and bold:
        pdfmetrics.registerFont(TTFont("ReportSans", regular))
        pdfmetrics.registerFont(TTFont("ReportSans-Bold", bold))
        return "ReportSans", "ReportSans-Bold"
    return "Helvetica", "Helvetica-Bold"


def _styles(font: str, bold: str):
    base = getSampleStyleSheet()
    return {
        "title": ParagraphStyle("title", parent=base["Title"], fontName=bold, fontSize=18,
                                textColor=NAVY, alignment=TA_LEFT, spaceAfter=4, leading=22),
        "subtitle": ParagraphStyle("subtitle", parent=base["Normal"], fontName=font, fontSize=10,
                                   textColor=GREY, spaceAfter=10),
        "h1": ParagraphStyle("h1", parent=base["Heading1"], fontName=bold, fontSize=13, textColor=NAVY,
                             spaceBefore=12, spaceAfter=6, leading=17),
        "body": ParagraphStyle("body", parent=base["BodyText"], fontName=font, fontSize=9.5, leading=13,
                               textColor=colors.HexColor("#111827"), alignment=TA_LEFT),
        "small": ParagraphStyle("small", parent=base["BodyText"], fontName=font, fontSize=8, leading=10.5,
                                textColor=GREY),
        "cell": ParagraphStyle("cell", parent=base["BodyText"], fontName=font, fontSize=8.5, leading=11),
        "cellb": ParagraphStyle("cellb", parent=base["BodyText"], fontName=bold, fontSize=8.5, leading=11,
                                textColor=colors.white),
        "note": ParagraphStyle("note", parent=base["BodyText"], fontName=font, fontSize=8.5, leading=11.5,
                               textColor=colors.HexColor("#7f1d1d"), backColor=colors.HexColor("#fef2f2"),
                               borderColor=colors.HexColor("#fecaca"), borderWidth=0.8, borderPadding=6,
                               spaceBefore=6, spaceAfter=6),
        "center": ParagraphStyle("center", parent=base["BodyText"], fontName=font, fontSize=8, leading=10,
                                 alignment=TA_CENTER, textColor=GREY),
    }


def _table(header: list[str], rows: list[list], widths: list[float], styles) -> Table:
    data = [[Paragraph(h, styles["cellb"]) for h in header]]
    for row in rows:
        data.append([Paragraph("" if v is None else str(v), styles["cell"]) for v in row])
    table = Table(data, colWidths=widths, repeatRows=1, hAlign="LEFT")
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), NAVY),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, LIGHT]),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 4),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]))
    return table


def _fmt(value) -> str:
    if value is None or value == "":
        return "—"
    if isinstance(value, list):
        return ", ".join(str(v) for v in value) or "—"
    return str(value)


def _entity_rows(report: dict) -> list[list]:
    props = report["entity"]["properties"]
    skip = {"id", "created_by", "data_source", "fictional"}
    rows = []
    for key in sorted(props):
        if key in skip:
            continue
        rows.append([key.replace("_", " ").capitalize(), _fmt(props[key])])
    return rows


def _path_rows(path: dict) -> list[list]:
    rows = []
    for i, edge in enumerate(path.get("edges", [])):
        a, b = (edge["source"], edge["target"]) if edge.get("forward", True) else (edge["target"], edge["source"])
        rows.append([f"Hop {i + 1}", a, edge["type"], b, _fmt(edge["properties"].get("role") or edge["properties"].get("weight") or "")])
    return rows


def render_graph_png(snapshot: dict) -> bytes:
    """Draw the ego network as a PNG (bytes) for the PDF."""
    G = nx.Graph()
    for node in snapshot["nodes"]:
        G.add_node(node["id"], label=node["label"], name=node["name"])
    for edge in snapshot["edges"]:
        G.add_edge(edge["source"], edge["target"], type=edge["type"])
    if G.number_of_nodes() == 0:
        G.add_node(snapshot["center"], label="Person", name=snapshot["center"])
    center = snapshot["center"]
    pos = nx.spring_layout(G, seed=42, k=0.9, iterations=200, center=None)
    fig, ax = plt.subplots(figsize=(9, 5.6)
                           , constrained_layout=True)
    fig.patch.set_facecolor("white")
    for label, meta in ENTITY_TYPES.items():
        members = [n for n in G if G.nodes[n]["label"] == label]
        if not members:
            continue
        sizes = [520 if n == center else 220 for n in members]
        nx.draw_networkx_nodes(G, pos, nodelist=members, node_size=sizes, node_color=meta["color"],
                               edgecolors="white", linewidths=1.5, ax=ax, label=meta["display"])
    nx.draw_networkx_edges(G, pos, width=1.2, edge_color="#94a3b8", alpha=0.8, ax=ax)
    labels = {n: G.nodes[n]["name"] if len(G.nodes[n]["name"]) <= 18 else G.nodes[n]["name"][:16] + "…" for n in G}
    nx.draw_networkx_labels(G, pos, labels, font_size=7.5, font_color="#111827", ax=ax)
    if center in pos:
        x, y = pos[center]
        ax.scatter([x], [y], s=900, facecolors="none", edgecolors="#0f1b2d", linewidths=2, zorder=5)
    ax.set_title("Documented network around " + G.nodes[center]["name"] + " (2 hops)", fontsize=11, color="#0f1b2d")
    ax.legend(loc="upper left", fontsize=8, frameon=False, title="Entity type", title_fontsize=8)
    ax.axis("off")
    buffer = io.BytesIO()
    fig.savefig(buffer, format="png", dpi=150, facecolor="white")
    plt.close(fig)
    return buffer.getvalue()


def render_pdf(report: dict) -> bytes:
    font, bold = _register_fonts()
    s = _styles(font, bold)
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm,
        topMargin=16 * mm, bottomMargin=18 * mm,
        title=report["title"], author="Crime Network Analysis (synthetic data)", subject="Investigation network report",
    )
    story = []
    entity = report["entity"]
    props = entity["properties"]

    # --- header -----------------------------------------------------------
    story.append(Paragraph(report["title"], s["title"]))
    story.append(Paragraph(
        f"Generated {report['generated_at']} by {report['generated_by']} · "
        f"Record {entity['id']} · {entity['label']} · Sensitivity: {report['sensitivity']}", s["subtitle"]))
    notice = ("SYNTHETIC TRAINING DATA — every person, organization, incident and location in this "
              "report is fictional. ") if report["fictional"] else ""
    story.append(Paragraph(notice + "This report summarises documented records and network metrics. "
                        "It is an investigative decision-support aid, not a finding of guilt.", s["note"]))

    # --- 1. entity ----------------------------------------------------------
    story.append(Paragraph("1. Entity summary", s["h1"]))
    story.append(_table(["Property", "Value"], _entity_rows(report), [45 * mm, 129 * mm], s))

    # --- 2. relationships --------------------------------------------------
    story.append(Paragraph("2. Documented relationships", s["h1"]))
    rel_rows = [
        [r["direction"].capitalize(), r["type"], f"{r['other']['label']}: {r['other']['name']} ({r['other']['id']})",
         _fmt({k: v for k, v in r["properties"].items() if k not in ("created_by", "rel_id", "created_at")})]
        for r in report["relationships"]
    ]
    if rel_rows:
        story.append(_table(["Direction", "Relationship", "Connected entity", "Details"], rel_rows,
                            [20 * mm, 32 * mm, 62 * mm, 60 * mm], s))
    else:
        story.append(Paragraph("No documented relationships for this entity.", s["body"]))
    story.append(Spacer(1, 6))
    story.append(_table(
        ["Relationship type", "Count", "Meaning"],
        [[r["type"], r["count"], r["description"]] for r in report["relationship_summary"]],
        [42 * mm, 15 * mm, 117 * mm], s))

    # --- 3. metrics --------------------------------------------------------
    story.append(Paragraph("3. Network metrics", s["h1"]))
    metrics = report["metrics"]
    if metrics.get("in_graph"):
        community = metrics.get("community") or {}
        story.append(_table(
            ["Metric", "Value", "Interpretation"],
            [
                ["Degree", metrics["degree"], "Number of documented relationships attached to this entity."],
                ["Degree centrality", metrics["degree_centrality"], "Degree divided by (nodes − 1); 1.0 would mean connected to everyone."],
                ["Degree rank", f"{metrics['degree_rank']} of {metrics.get('community', {}).get('size', '') or ''}".strip(), "Position when all entities are ordered by degree."],
                ["Betweenness centrality", metrics["betweenness"], "Share of shortest routes between other entities that pass through this one (0–1)."],
                ["Betweenness rank", metrics["betweenness_rank"], "Position when all entities are ordered by betweenness."],
                ["Local clustering", metrics["clustering"], "How many of this entity's neighbours are also linked to each other (0–1)."],
                ["Network density", metrics["density"], "Share of possible relationships that actually exist in the whole graph."],
                ["Community", f"#{community.get('id')} ({community.get('size')} members)" if community else "—",
                 "Group found by community detection; groups reflect graph structure only."],
            ],
            [40 * mm, 30 * mm, 104 * mm], s))
    else:
        story.append(Paragraph("This entity has no relationships, so network metrics are not defined.", s["body"]))
    story.append(Spacer(1, 6))
    story.append(Paragraph(report["disclaimer"], s["note"]))

    # --- 4. strongest connections -----------------------------------------
    story.append(Paragraph("4. Strongest documented connections", s["h1"]))
    strength = report["strength"]
    rows = [[t["name"], t["label"], t["id"], ", ".join(t["types"]), f"{t['score']:.2f}", t["level"].capitalize()]
            for t in strength["top"]]
    story.append(_table(["Entity", "Type", "ID", "Link types", "Strength", "Level"], rows,
                        [40 * mm, 25 * mm, 30 * mm, 40 * mm, 18 * mm, 21 * mm], s))
    story.append(Spacer(1, 4))
    story.append(Paragraph("Strength formula: " + strength["formula"], s["small"]))

    # --- 5. shortest path --------------------------------------------------
    if report.get("path"):
        story.append(Paragraph("5. Shortest path to " + report["path"]["to"], s["h1"]))
        path = report["path"]
        if path.get("found"):
            story.append(Paragraph(
                f"Length: {path['hops']} hop(s). Route: " + " → ".join(n["name"] for n in path["nodes"]) + ".",
                s["body"]))
            story.append(Spacer(1, 4))
            story.append(_table(["Step", "From", "Relationship", "To", "Detail"], _path_rows(path),
                                [14 * mm, 32 * mm, 38 * mm, 32 * mm, 58 * mm], s))
        else:
            story.append(Paragraph(path.get("message", "No path found."), s["body"]))

    # --- 6. communities ----------------------------------------------------
    if report.get("communities"):
        comms = report["communities"]
        idx = 5 if report.get("path") else 5
        story.append(Paragraph("6. Community detection", s["h1"]))
        story.append(Paragraph(
            f"Algorithm: {comms['algorithm']} ({comms['engine']}). {comms['count']} communities found; "
            f"modularity {comms['modularity']}. The entity's own community is marked with ●.", s["body"]))
        rows = [["●" if c["is_own"] else "", f"#{c['id']}", c["size"], c["core"] or "—",
                 ", ".join(f"{k} {v}" for k, v in c["label_counts"].items()),
                 ", ".join(c["members"]) + (" …" if c["size"] > len(c["members"]) else "")]
                for c in comms["items"]]
        story.append(_table(["", "Community", "Size", "Core", "Composition", "Members (first 12)"], rows,
                            [6 * mm, 20 * mm, 12 * mm, 35 * mm, 35 * mm, 66 * mm], s))

    # --- 7. graph snapshot -------------------------------------------------
    if report.get("snapshot"):
        story.append(Paragraph("7. Network graph snapshot", s["h1"]))
        story.append(Paragraph("Nodes are coloured by entity type; the ringed node is the subject of this report. "
                               "Lines are documented relationships (two hops).", s["body"]))
        png = render_graph_png(report["snapshot"])
        img = Image(io.BytesIO(png), width=160 * mm, height=160 * mm * 5.6 / 9)
        img.hAlign = "CENTER"
        story.append(img)

    def footer(canvas, doc_):
        canvas.saveState()
        canvas.setFont(font, 7.5)
        canvas.setFillColor(GREY)
        canvas.drawString(18 * mm, 10 * mm, "Crime Network Analysis — synthetic data, decision support only")
        canvas.drawRightString(A4[0] - 18 * mm, 10 * mm, f"Page {doc_.page}")
        canvas.restoreState()

    doc.build(story, onFirstPage=footer, onLaterPages=footer)
    return buffer.getvalue()
